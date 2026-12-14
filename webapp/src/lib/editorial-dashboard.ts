import { createHash, createHmac } from 'node:crypto';
import { EDITORIAL_BATCH_SIZE, EDITORIAL_DISPLAY_SIZE, type EditorialBatch } from './editorial';
import { assignmentRoleMask, canAccessEditorialMetadata, editorialUserId, isScopedEditor, isUnrestrictedEditor, type EditorialActor } from './editorial-access';
import { editorialSearchCandidates } from './editorial-search';
import { assignedDashboardPath, dashboardMetadata, dashboardPath, draftFilename, editorialDirectory, gitOid, indexVersion, manifestPath, parseManifest, parseShard, scopedDashboardFields, shardPath, type IndexManifest } from './editorial-index';
import { editorialBranch, getEditorialRepository, githubToken, type Repository } from './github-config';
import { draftSummary } from './editorial-summary';
import { blobText, githubQuery, type GitHubTextBlob } from './github-query';

const indexedBatchQuery = `query($owner:String!,$repo:String!,$ref:String!,$directory:String!,$manifest:String!,$shard:String!,$includeShard:Boolean!,$dashboard:String!,$includeDashboard:Boolean!){
  repository(owner:$owner,name:$repo){
    visibility
    ref(qualifiedName:$ref){name}
    object(expression:$directory){... on Tree{oid}}
    manifest:object(expression:$manifest){... on Blob{oid text isTruncated}}
    shard:object(expression:$shard) @include(if:$includeShard){... on Blob{oid text isTruncated}}
    dashboard:object(expression:$dashboard) @include(if:$includeDashboard){... on Blob{oid}}
  }
}`;

const dashboardTreeQuery = `query($owner:String!,$repo:String!,$ref:String!,$directory:String!,$manifest:String!){
  repository(owner:$owner,name:$repo){
    visibility
    ref(qualifiedName:$ref){name}
    object(expression:$directory){... on Tree{oid entries{name oid mode type}}}
    manifest:object(expression:$manifest){... on Blob{oid}}
  }
}`;

interface TreeEntry {
  name: string;
  oid: string;
  mode: number;
  type: string;
}

interface TreeResult {
  visibility: string;
  ref: { name: string } | null;
  object: { oid: string; entries?: TreeEntry[] } | null;
  manifest?: GitHubTextBlob | null;
  shard?: GitHubTextBlob | null;
  dashboard?: { oid: string } | null;
}

async function streamDashboard({ owner, repo }: Repository, token: string, oid: string, signal?: AbortSignal) {
  try {
    const response = await fetch(`https://api.github.com/repos/${owner}/${repo}/git/blobs/${oid}`, {
      cache: 'no-store',
      redirect: 'error',
      signal,
      headers: {
        Accept: 'application/vnd.github.raw+json',
        Authorization: `Bearer ${token}`,
        'User-Agent': 'ThaiOML Studio',
      },
    });
    if (response.ok) return response.body;
    await response.body?.cancel();
  } catch {
    // The first shard is already available if the dashboard blob fails.
  }
  return null;
}

function scopedSnapshotOids(manifest: IndexManifest, actor: EditorialActor, mask: number) {
  const scoped = manifest.scopedDashboards;
  if (!scoped || !manifest.assignedDashboards) return null;
  const labels = [
    actor.roles.includes('division_editor') ? actor.scope?.divisions ?? [] : [],
    actor.roles.includes('section_editor') ? actor.scope?.sections ?? [] : [],
  ];
  const oids = scopedDashboardFields.flatMap((field, index) => {
    const snapshots = scoped[field];
    return labels[index].flatMap(label => {
      const key = label.toLowerCase();
      return Object.hasOwn(snapshots, key) ? [snapshots[key]] : [];
    });
  });
  const assignments = Object.hasOwn(manifest.assignedDashboards, actor.userId)
    ? manifest.assignedDashboards[actor.userId][mask] : undefined;
  if (assignments) oids.push(assignments);
  const distinct = [...new Set(oids)];
  // Keep GitHub subrequests bounded even for an account with many labels.
  return distinct.length <= 16 ? distinct : null;
}

function streamScopedDashboards(repository: Repository, token: string, oids: string[]) {
  const encoder = new TextEncoder();
  const abort = new AbortController();
  let index = 0;
  let reader: ReadableStreamDefaultReader<Uint8Array> | undefined;
  return new ReadableStream<Uint8Array>({
    start(controller) {
      controller.enqueue(encoder.encode('['));
    },
    async pull(controller) {
      if (!reader) {
        if (index === oids.length) {
          controller.enqueue(encoder.encode(']'));
          controller.close();
          return;
        }
        const body = await streamDashboard(repository, token, oids[index], abort.signal);
        if (abort.signal.aborted) {
          await body?.cancel();
          return;
        }
        if (!body) throw new Error('Scoped dashboard snapshot is unavailable.');
        reader = body.getReader();
        if (index++ > 0) controller.enqueue(encoder.encode(','));
      }
      const { value, done } = await reader.read();
      if (abort.signal.aborted) return;
      if (done) {
        reader.releaseLock();
        reader = undefined;
        // Schedule the next read even when the just-finished chunk was empty.
        controller.enqueue(new Uint8Array());
      } else {
        controller.enqueue(value);
      }
    },
    async cancel() {
      abort.abort();
      await reader?.cancel();
    },
  });
}

type CacheRequest = { revision: string | null; differential: boolean; skip: ReadonlySet<number> };
type Layout = { tree: string | null; shards: string[] };
type DashboardResult = (EditorialBatch | { dashboard: ReadableStream<Uint8Array> } | { unchanged: true } |
  { layout: Layout }) & { revision: string; shard?: string; shardOffset?: number };

export async function loadEditorialBatch(
  actor: EditorialActor, cursor: EditorialBatch['nextCursor'], search = '', paged = false, cache?: CacheRequest,
): Promise<DashboardResult | { liveTree: string } | { refreshing: true } | null> {
  const repository = getEditorialRepository();
  const token = githubToken();
  const ref = `refs/heads/${editorialBranch}`;
  const offset = cursor?.offset ?? 0;
  const page = offset / EDITORIAL_BATCH_SIZE;
  const variables = { ref, directory: `${ref}:${editorialDirectory}`, manifest: `${ref}:${manifestPath}` };
  const access = createHmac('sha256', token).update(JSON.stringify([
    1, repository.owner, repository.repo, editorialBranch, indexVersion, actor.userId, [...new Set(actor.roles)].sort(),
    actor.scope?.divisions.map(label => label.toLowerCase()).sort(),
    actor.scope?.sections.map(label => label.toLowerCase()).sort(),
  ])).digest('hex');
  const revisionFor = (result: TreeResult) => access + '.' + createHash('sha256')
    .update(JSON.stringify([result.object?.oid, result.manifest?.oid])).digest('hex');
  const initial = !cursor && !search;
  const expected = cache?.revision;
  const requiresMatch = !initial && !(cursor?.offset === 0 && !search && !paged);

  // A pinned offset of zero resumes a first-page index miss.
  if (!cursor || ((offset > 0 || paged || search) && Number.isInteger(page))) {
    const allDrafts = isUnrestrictedEditor(actor.roles);
    const userId = actor.userId;
    const mask = assignmentRoleMask(actor.roles);
    const assignedPath = !isScopedEditor(actor.roles) && mask && editorialUserId.test(userId)
      ? assignedDashboardPath(userId, mask) : null;
    const snapshotPath = allDrafts ? dashboardPath : assignedPath;
    const indexed = await githubQuery<TreeResult>(indexedBatchQuery, repository, token, {
      ...variables, shard: `${ref}:${shardPath(page)}`, includeShard: !search,
      dashboard: `${ref}:${snapshotPath ?? dashboardPath}`, includeDashboard: !cursor && !search && !paged && snapshotPath !== null,
    });
    assertPrivateBranch(indexed);
    if (cursor && cursor.tree !== indexed.object?.oid) return null;
    const revision = revisionFor(indexed);
    if (requiresMatch && expected && expected !== revision) return null;
    if (initial && expected === revision) return { revision, unchanged: true };
    const treeOid = indexed.object?.oid ?? null;
    const manifest = parseManifest(blobText(indexed.manifest), true);
    if (manifest && manifest.tree === treeOid) {
      if (initial && cache?.differential && expected?.startsWith(access + '.') && manifest.version === indexVersion) {
        return { revision, layout: { tree: treeOid, shards: manifest.shards } };
      }
      if (search && manifest.version !== indexVersion) return { refreshing: true };
      if (offset >= manifest.count) return { revision, articles: [], hubs: [], nextCursor: null };
      if (!cursor && !search && !paged) {
        if (!allDrafts && isScopedEditor(actor.roles)) {
          const oids = scopedSnapshotOids(manifest, actor, mask);
          if (oids) return { revision, dashboard: streamScopedDashboards(repository, token, oids) };
        }
        let oid = allDrafts ? manifest.dashboard : undefined;
        if (!allDrafts && assignedPath && manifest.assignedDashboards) {
          const snapshots = Object.hasOwn(manifest.assignedDashboards, userId) ? manifest.assignedDashboards[userId] : undefined;
          oid = snapshots?.[mask];
          if (!oid && !indexed.dashboard?.oid) return { revision, articles: [], collections: [], hubs: [], nextCursor: null };
        }
        if (oid && oid === indexed.dashboard?.oid) {
          const dashboard = await streamDashboard(repository, token, oid);
          if (dashboard) return { revision, dashboard };
        }
      }
      const candidates = search ? editorialSearchCandidates(manifest.search, manifest.shards.length, search, page, cache?.skip) : null;
      const selectedPage = candidates ? candidates[0] : page;
      if (selectedPage === undefined) return { revision, articles: [], hubs: [], nextCursor: null };
      const oid = manifest.shards[selectedPage];
      const shard = !search && selectedPage === page ? indexed.shard : (await githubQuery<{ shard: GitHubTextBlob | null }>(
        `query($owner:String!,$repo:String!,$oid:GitObjectID!){repository(owner:$owner,name:$repo){shard:object(oid:$oid){... on Blob{oid text isTruncated}}}}`,
        repository, token, { oid },
      )).shard;
      const selectedOffset = selectedPage * EDITORIAL_BATCH_SIZE;
      const text = blobText(shard);
      const entries = text !== null && shard?.oid === oid
        ? parseShard(text, Math.min(EDITORIAL_BATCH_SIZE, manifest.count - selectedOffset)) : null;
      if (entries && treeOid) {
        const articles: EditorialBatch['articles'] = [];
        const collections: NonNullable<EditorialBatch['collections']> = [];
        for (const { path, data, collection } of entries) {
          if (!canAccessEditorialMetadata(data, actor)) continue;
          articles.push({ path, data: dashboardMetadata(data) });
          if (collection) collections.push(collection);
        }
        const next = candidates
          ? (candidates[1] ?? manifest.shards.length) * EDITORIAL_BATCH_SIZE
          : offset + entries.length;
        return { revision, shard: oid, shardOffset: selectedOffset, articles, collections, hubs: [], nextCursor: next < manifest.count ? { tree: treeOid, offset: next } : null };
      }
    }
    if (search) return { refreshing: true };
    // Keep cold session verification and live Markdown parsing in separate requests.
    if (!cursor && treeOid) return { liveTree: treeOid };
  }

  if (search) return { refreshing: true };
  const live = await githubQuery<TreeResult>(dashboardTreeQuery, repository, token, variables);
  assertPrivateBranch(live);
  const tree = live.object;
  if (cursor && cursor.tree !== tree?.oid) return null;
  const revision = revisionFor(live);
  if (requiresMatch && expected && expected !== revision) return null;
  if (initial && expected === revision) return { revision, unchanged: true };

  const articles: EditorialBatch['articles'] = [];
  const hubs: EditorialBatch['hubs'] = [];
  const entries = tree?.entries;
  if (!tree || !entries) return { revision, articles, hubs, nextCursor: null };

  // Walk Git tree order, looking one valid draft ahead to detect another page.
  const batch: TreeEntry[] = [];
  let available = 0;
  for (const entry of entries) {
    if (entry.type !== 'blob' || entry.mode !== 0o100644 || !draftFilename.test(entry.name) || !gitOid.test(entry.oid)) continue;
    if (available++ < offset) continue;
    if (batch.length === EDITORIAL_DISPLAY_SIZE) break;
    batch.push(entry);
  }
  if (!batch.length) return { revision, articles, hubs, nextCursor: null };

  const fields = batch.map(({ oid }, index) => `a${index}:object(oid:"${oid}"){... on Blob{text isTruncated}}`).join('\n');
  const blobs = await githubQuery<Record<string, GitHubTextBlob | null>>(
    `query($owner:String!,$repo:String!){repository(owner:$owner,name:$repo){${fields}}}`,
    repository, token,
  );
  for (const [index, file] of batch.entries()) {
    const text = blobText(blobs[`a${index}`]);
    if (text === null) throw new Error('GitHub returned incomplete article content.');
    const { article, hub } = draftSummary(`${editorialDirectory}/${file.name}`, text);
    if (!canAccessEditorialMetadata(article.data, actor)) continue;
    if (hub) hubs.push(hub);
    articles.push(article);
  }

  const nextOffset = offset + batch.length;
  return { revision, articles, hubs, nextCursor: available > nextOffset ? { tree: tree.oid, offset: nextOffset } : null };
}

function assertPrivateBranch(result: TreeResult) {
  if (result.visibility !== 'PRIVATE') throw new Error('The editorial repository must be private.');
  if (!result.ref) throw new Error('The editorial branch is unavailable.');
}
