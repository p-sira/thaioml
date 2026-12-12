import { EDITORIAL_BATCH_SIZE, EDITORIAL_DISPLAY_SIZE, type EditorialBatch } from './editorial';
import { assignmentRoleMask, canAccessEditorialMetadata, editorialUsername, isScopedEditor, isUnrestrictedEditor, type EditorialActor } from './editorial-access';
import { assignedDashboardPath, dashboardMetadata, dashboardPath, draftFilename, editorialDirectory, gitOid, manifestPath, parseManifest, parseShard, shardPath } from './editorial-index';
import { editorialBranch, getEditorialRepository, githubToken, type Repository } from './github-config';
import { draftSummary } from './editorial-summary';
import { blobText, githubQuery, type GitHubTextBlob } from './github-query';

const indexedBatchQuery = `query($owner:String!,$repo:String!,$ref:String!,$directory:String!,$manifest:String!,$shard:String!,$dashboard:String!,$includeDashboard:Boolean!){
  repository(owner:$owner,name:$repo){
    visibility
    ref(qualifiedName:$ref){name}
    object(expression:$directory){... on Tree{oid}}
    manifest:object(expression:$manifest){... on Blob{text isTruncated}}
    shard:object(expression:$shard){... on Blob{oid text isTruncated}}
    dashboard:object(expression:$dashboard) @include(if:$includeDashboard){... on Blob{oid}}
  }
}`;

const dashboardTreeQuery = `query($owner:String!,$repo:String!,$ref:String!,$directory:String!){
  repository(owner:$owner,name:$repo){
    visibility
    ref(qualifiedName:$ref){name}
    object(expression:$directory){... on Tree{oid entries{name oid mode type}}}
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

async function streamDashboard({ owner, repo }: Repository, token: string, oid: string) {
  try {
    const response = await fetch(`https://api.github.com/repos/${owner}/${repo}/git/blobs/${oid}`, {
      cache: 'no-store',
      redirect: 'error',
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

export async function loadEditorialBatch(actor: EditorialActor, cursor: EditorialBatch['nextCursor']): Promise<EditorialBatch | { liveTree: string } | { dashboard: ReadableStream<Uint8Array> } | null> {
  const repository = getEditorialRepository();
  const token = githubToken();
  const ref = `refs/heads/${editorialBranch}`;
  const offset = cursor?.offset ?? 0;
  const page = offset / EDITORIAL_BATCH_SIZE;
  const variables = { ref, directory: `${ref}:${editorialDirectory}` };

  // A pinned offset of zero resumes a first-page index miss.
  if (!cursor || (offset > 0 && Number.isInteger(page))) {
    const allDrafts = isUnrestrictedEditor(actor.roles);
    const username = actor.username.toLowerCase();
    const mask = assignmentRoleMask(actor.roles);
    const assignedPath = !isScopedEditor(actor.roles) && mask && editorialUsername.test(username)
      ? assignedDashboardPath(username, mask) : null;
    const snapshotPath = allDrafts ? dashboardPath : assignedPath;
    const indexed = await githubQuery<TreeResult>(indexedBatchQuery, repository, token, {
      ...variables, manifest: `${ref}:${manifestPath}`, shard: `${ref}:${shardPath(page)}`,
      dashboard: `${ref}:${snapshotPath ?? dashboardPath}`, includeDashboard: !cursor && snapshotPath !== null,
    });
    assertPrivateBranch(indexed);
    if (cursor && cursor.tree !== indexed.object?.oid) return null;
    const treeOid = indexed.object?.oid ?? null;
    const manifest = parseManifest(blobText(indexed.manifest));
    if (manifest && manifest.tree === treeOid) {
      if (offset >= manifest.count) return { articles: [], hubs: [], nextCursor: null };
      if (!cursor) {
        let oid = allDrafts ? manifest.dashboard : undefined;
        if (!allDrafts && assignedPath && manifest.assignedDashboards) {
          const snapshots = Object.hasOwn(manifest.assignedDashboards, username) ? manifest.assignedDashboards[username] : undefined;
          oid = snapshots?.[mask];
          if (!oid && !indexed.dashboard?.oid) return { articles: [], collections: [], hubs: [], nextCursor: null };
        }
        if (oid && oid === indexed.dashboard?.oid) {
          const dashboard = await streamDashboard(repository, token, oid);
          if (dashboard) return { dashboard };
        }
      }
      const text = blobText(indexed.shard);
      const entries = text !== null && indexed.shard?.oid === manifest.shards[page]
        ? parseShard(text, Math.min(EDITORIAL_BATCH_SIZE, manifest.count - offset)) : null;
      if (entries && treeOid) {
        const articles: EditorialBatch['articles'] = [];
        const collections: NonNullable<EditorialBatch['collections']> = [];
        for (const { path, data, collection } of entries) {
          if (!canAccessEditorialMetadata(data, actor)) continue;
          articles.push({ path, data: dashboardMetadata(data) });
          if (collection) collections.push(collection);
        }
        const next = offset + entries.length;
        return { articles, collections, hubs: [], nextCursor: next < manifest.count ? { tree: treeOid, offset: next } : null };
      }
    }
    // Keep cold session verification and live Markdown parsing in separate requests.
    if (!cursor && treeOid) return { liveTree: treeOid };
  }

  const live = await githubQuery<TreeResult>(dashboardTreeQuery, repository, token, variables);
  assertPrivateBranch(live);
  const tree = live.object;
  if (cursor && cursor.tree !== tree?.oid) return null;

  const articles: EditorialBatch['articles'] = [];
  const hubs: EditorialBatch['hubs'] = [];
  const entries = tree?.entries;
  if (!tree || !entries) return { articles, hubs, nextCursor: null };

  // Walk Git tree order, looking one valid draft ahead to detect another page.
  const batch: TreeEntry[] = [];
  let available = 0;
  for (const entry of entries) {
    if (entry.type !== 'blob' || entry.mode !== 0o100644 || !draftFilename.test(entry.name) || !gitOid.test(entry.oid)) continue;
    if (available++ < offset) continue;
    if (batch.length === EDITORIAL_DISPLAY_SIZE) break;
    batch.push(entry);
  }
  if (!batch.length) return { articles, hubs, nextCursor: null };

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
  return { articles, hubs, nextCursor: available > nextOffset ? { tree: tree.oid, offset: nextOffset } : null };
}

function assertPrivateBranch(result: TreeResult) {
  if (result.visibility !== 'PRIVATE') throw new Error('The editorial repository must be private.');
  if (!result.ref) throw new Error('The editorial branch is unavailable.');
}
