import { createHash, createHmac } from 'node:crypto';
import { EDITORIAL_BATCH_SIZE, EDITORIAL_DISPLAY_SIZE, type EditorialBatch } from './editorial';
import { assignmentRoleMask, canAccessEditorialMetadata, canEditEditorialMetadata, editorialUserId, isScopedEditor, isUnrestrictedEditor, type EditorialActor } from './editorial-access';
import { editorialSearchCandidates, editorialSearchTerms, type EditorialSearchOptions } from './editorial-search';
import publishedCatalog from '../../public/studio-articles.json';

import { assignedDashboardPath, dashboardMetadata, dashboardPath, draftFilename, editorialDirectory, gitOid, indexVersion, manifestPath, maxIndexDeltaEntries, parseManifest, parseShard, scopedDashboardFields, shardPath, type IndexEntry, type IndexManifest } from './editorial-index';
import { editorialBranch, getEditorialRepository, githubToken, type Repository } from './github-config';
import { draftSummary } from './editorial-summary';
import { blobText, githubQuery, type GitHubTextBlob } from './github-query';
import type { DashboardSnapshotPatch } from './studio-index-protocol';
import { articleConceptId } from './terminology';
import { readArticleFrontmatter } from './article-frontmatter';
import publishedConcepts from '../../.source/published-concepts.json';

const publishedSearch = publishedCatalog.map(article => ({ ...editorialSearchTerms(article), data: article.data }));

function searchOptions(manifest: IndexManifest, actor: EditorialActor, search: string, status?: string): EditorialSearchOptions {
  const filenames = (status === 'published' || (search && !status)) &&
    (isUnrestrictedEditor(actor.roles) || isScopedEditor(actor.roles))
    ? publishedSearch.filter(({ terms, data }) =>
      canEditEditorialMetadata(data, actor) && terms.some(term => term.includes(search))).map(({ filename }) => filename)
    : undefined;
  return { status, shardStatuses: manifest.shardStatuses, filenames };
}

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

const searchTreesQuery = `query($owner:String!,$repo:String!,$current:GitObjectID!,$prior:GitObjectID!,$includePrior:Boolean!){
  repository(owner:$owner,name:$repo){
    current:object(oid:$current){... on Tree{oid entries{name oid mode type}}}
    prior:object(oid:$prior) @include(if:$includePrior){... on Tree{oid entries{name oid mode type}}}
  }
}`;

const coverageQuery = `query($owner:String!,$repo:String!,$ref:String!,$directory:String!,$manifest:String!,$published:String!){
  repository(owner:$owner,name:$repo){
    visibility
    ref(qualifiedName:$ref){name}
    object(expression:$directory){... on Tree{oid}}
    manifest:object(expression:$manifest){... on Blob{text isTruncated}}
    published:object(expression:$published){... on Tree{entries{name oid mode type}}}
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
      redirect: 'manual',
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

type CacheRequest = { revision: string | null; differential: boolean; skip: ReadonlySet<number>; preferSnapshot?: boolean; dashboardBlob?: string };
type Layout = { tree: string | null; shards: string[] };
type DashboardResult = (EditorialBatch | { dashboard: ReadableStream<Uint8Array>; dashboardBlob?: string } |
  { unchanged: true } | { layout: Layout } | { patch: DashboardSnapshotPatch }) &
  { revision: string; shard?: string; shardOffset?: number };

function draftFiles(entries: TreeEntry[]) {
  return entries.filter(entry => entry.type === 'blob' && entry.mode === 0o100644 && draftFilename.test(entry.name) && gitOid.test(entry.oid));
}

async function readArticleTexts(repository: Repository, token: string, files: TreeEntry[]) {
  const texts: string[] = [];
  for (let start = 0; start < files.length; start += EDITORIAL_DISPLAY_SIZE) {
    const batch = files.slice(start, start + EDITORIAL_DISPLAY_SIZE);
    const fields = batch.map(({ oid }, index) => `a${index}:object(oid:"${oid}"){... on Blob{text isTruncated}}`).join('\n');
    const blobs = await githubQuery<Record<string, GitHubTextBlob | null>>(
      `query($owner:String!,$repo:String!){repository(owner:$owner,name:$repo){${fields}}}`,
      repository, token,
    );
    for (const index of batch.keys()) {
      const text = blobText(blobs[`a${index}`]);
      if (text === null) throw new Error('GitHub returned incomplete article content.');
      texts.push(text);
    }
  }
  return texts;
}

async function liveDraftSummaries(repository: Repository, token: string, actor: EditorialActor, files: TreeEntry[]) {
  const articles: EditorialBatch['articles'] = [];
  const hubs: EditorialBatch['hubs'] = [];
  const texts = await readArticleTexts(repository, token, files);
  for (const [index, file] of files.entries()) {
    const { article, hub } = draftSummary(`${editorialDirectory}/${file.name}`, texts[index]);
    if (!canAccessEditorialMetadata(article.data, actor)) continue;
    if (hub) hubs.push(hub);
    articles.push(article);
  }
  return { articles, hubs };
}

async function readShard(repository: Repository, token: string, manifest: IndexManifest, page: number) {
  const oid = manifest.shards[page];
  const { shard } = await githubQuery<{ shard: GitHubTextBlob | null }>(
    `query($owner:String!,$repo:String!,$oid:GitObjectID!){repository(owner:$owner,name:$repo){shard:object(oid:$oid){... on Blob{oid text isTruncated}}}}`,
    repository, token, { oid },
  );
  return shard;
}

function authorizedEntries(entries: IndexEntry[], actor: EditorialActor) {
  const articles: EditorialBatch['articles'] = [];
  const collections: NonNullable<EditorialBatch['collections']> = [];
  for (const { path, data, collection } of entries) {
    if (!canAccessEditorialMetadata(data, actor)) continue;
    articles.push({ path, data: dashboardMetadata(data) });
    if (collection) collections.push(collection);
  }
  return { articles, collections, hubs: [] };
}

function verifiedShard(shard: GitHubTextBlob | null | undefined, manifest: IndexManifest, page: number) {
  const text = blobText(shard);
  return text !== null && shard?.oid === manifest.shards[page]
    ? parseShard(text, Math.min(EDITORIAL_BATCH_SIZE, manifest.count - page * EDITORIAL_BATCH_SIZE)) : null;
}

async function draftConceptCoverage(repository: Repository, token: string, tree: string, manifest: IndexManifest | null) {
  if (manifest?.tree === tree && manifest.concepts) return manifest.concepts.flat();
  if (!manifest?.tree || !manifest.concepts) throw new Error('The editorial concept index is being refreshed.');

  const { current, prior } = await githubQuery<{
    current: TreeResult['object']; prior: TreeResult['object'];
  }>(searchTreesQuery, repository, token, { current: tree, prior: manifest.tree, includePrior: true });
  if (current?.oid !== tree || prior?.oid !== manifest.tree || !current.entries || !prior.entries) {
    throw new Error('The editorial trees are unavailable.');
  }
  const files = draftFiles(current.entries);
  const indexedFiles = draftFiles(prior.entries);
  if (indexedFiles.length !== manifest.count) throw new Error('The editorial tree does not match the index.');
  const oldByName = new Map(indexedFiles.map(file => [file.name, file.oid]));
  const currentByName = new Map(files.map(file => [file.name, file.oid]));
  const changed = files.filter(file => oldByName.get(file.name) !== file.oid);
  const unchanged = (file: TreeEntry) => currentByName.get(file.name) === file.oid;
  if (changed.length > maxIndexDeltaEntries || indexedFiles.filter(file => !unchanged(file)).length > maxIndexDeltaEntries) {
    throw new Error('The editorial concept index is being refreshed.');
  }

  const concepts = await Promise.all(manifest.concepts.map(async (ids, page) => {
    const start = page * EDITORIAL_BATCH_SIZE;
    const oldFiles = indexedFiles.slice(start, start + EDITORIAL_BATCH_SIZE);
    const retained = oldFiles.filter(unchanged);
    if (!ids.length || !retained.length) return [];
    if (retained.length === oldFiles.length) return ids;
    const entries = verifiedShard(await readShard(repository, token, manifest, page), manifest, page);
    if (!entries || entries.some((entry, i) => entry.path !== `${editorialDirectory}/${oldFiles[i].name}`)) {
      throw new Error('The editorial concept index is incomplete.');
    }
    return entries.filter((_, i) => unchanged(oldFiles[i])).map(entry => articleConceptId(entry.data));
  }));
  const changedConcepts = (await readArticleTexts(repository, token, changed))
    .map(text => articleConceptId(readArticleFrontmatter(text).data));
  return [...concepts.flat(), ...changedConcepts];
}

/** Read concept coverage at the current Git revision without sending draft metadata to viewers. */
export async function articleConceptCoverage() {
  const repository = getEditorialRepository();
  const token = githubToken();
  const ref = `refs/heads/${editorialBranch}`;
  const result = await githubQuery<TreeResult & { published: { entries: TreeEntry[] } | null }>(
    coverageQuery, repository, token, {
      ref, directory: `${ref}:${editorialDirectory}`, manifest: `${ref}:${manifestPath}`, published: `${ref}:articles`,
    },
  );
  assertPrivateBranch(result);
  const published = draftFiles(result.published?.entries ?? []);
  const known: Record<string, string | null> = publishedConcepts;
  const [drafts, newPublishedTexts] = await Promise.all([
    result.object ? draftConceptCoverage(repository, token, result.object.oid, parseManifest(blobText(result.manifest), true)) : [],
    readArticleTexts(repository, token, published.filter(file => !Object.hasOwn(known, file.oid))),
  ]);
  return new Set([
    ...drafts,
    ...published.map(file => known[file.oid]),
    ...newPublishedTexts.map(text => articleConceptId(readArticleFrontmatter(text).data)),
  ].filter((id): id is string => Boolean(id)));
}

function inaccessibleShards(manifest: IndexManifest, actor: EditorialActor, skip?: ReadonlySet<number>) {
  if (!manifest.shardAccess || isUnrestrictedEditor(actor.roles)) return undefined;
  const mask = assignmentRoleMask(actor.roles);
  const excluded = new Set(skip);
  for (const [page, { assignments, divisions, sections }] of manifest.shardAccess.entries()) {
    if (((assignments[actor.userId] ?? 0) & mask) ||
      canEditEditorialMetadata({ editorial_division: divisions, editorial_section: sections }, actor)) continue;
    excluded.add(page);
  }
  return excluded;
}

/** A delta is staged in the same Git commit as the changes to its exact tree. */
async function batchFromDelta(repository: Repository, token: string, actor: EditorialActor,
  manifest: IndexManifest, revision: string, search: string, page: number, indexedShard?: GitHubTextBlob | null, status?: string,
): Promise<DashboardResult> {
  const delta = manifest.delta!;
  const tree = delta.tree;
  const result = (data: Pick<EditorialBatch, 'articles' | 'hubs' | 'collections'>, next?: number): DashboardResult => ({
    ...data, revision, nextCursor: tree && next !== undefined ? { tree, offset: next * EDITORIAL_BATCH_SIZE } : null,
  });
  if (!tree) return result({ articles: [], hubs: [] });
  const changed = new Set([...delta.removed, ...delta.entries.map(entry => entry.path)]);
  const excluded = inaccessibleShards(manifest, actor);
  const changes = excluded ? delta.entries.filter(({ data }) => canAccessEditorialMetadata(data, actor)) : delta.entries;
  const deltaPages = Math.ceil(changes.length / EDITORIAL_BATCH_SIZE);
  const start = Math.max(0, page - deltaPages);
  const candidates = search || status || excluded
    ? editorialSearchCandidates(manifest.search, manifest.shards.length, search, start, excluded,
      searchOptions(manifest, actor, search, status))
    : [start, start + 1].filter(candidate => candidate < manifest.shards.length);
  if (page < deltaPages) {
    const next = page + 1 < deltaPages ? page + 1 : candidates[0] === undefined ? undefined : deltaPages + candidates[0];
    return result(authorizedEntries(changes.slice(page * EDITORIAL_BATCH_SIZE, (page + 1) * EDITORIAL_BATCH_SIZE), actor), next);
  }
  const selected = candidates[0];
  if (selected === undefined) return result({ articles: [], hubs: [] });
  const next = candidates[1] === undefined ? undefined : deltaPages + candidates[1];
  const shard = !search && selected === page && indexedShard !== undefined
    ? indexedShard : await readShard(repository, token, manifest, selected);
  const entries = verifiedShard(shard, manifest, selected);
  if (entries) return result(authorizedEntries(entries.filter(entry => !changed.has(entry.path)), actor), next);

  // An unreadable shard can be recovered from the immutable indexed tree.
  // The delta proves that only the excluded paths changed since that tree.
  if (!manifest.tree) throw new Error('Previous editorial tree is unavailable.');
  const { current } = await githubQuery<{ current: TreeResult['object'] }>(searchTreesQuery, repository, token, {
    current: manifest.tree, prior: manifest.tree, includePrior: false,
  });
  if (current?.oid !== manifest.tree || !current.entries) throw new Error('Previous editorial tree is unavailable.');
  const files = draftFiles(current.entries);
  if (files.length !== manifest.count) throw new Error('Previous editorial tree does not match the index.');
  return result(await liveDraftSummaries(repository, token, actor,
    files.slice(selected * EDITORIAL_BATCH_SIZE, (selected + 1) * EDITORIAL_BATCH_SIZE)
      .filter(file => !changed.has(`${editorialDirectory}/${file.name}`))), next);
}

async function searchWithoutCurrentIndex(
  repository: Repository, token: string, actor: EditorialActor, tree: string | null,
  manifest: IndexManifest | null, revision: string, search: string, page: number, invalidPage?: number, status?: string,
): Promise<DashboardResult> {
  const empty = { revision, articles: [], hubs: [], nextCursor: null };
  if (!tree) return empty;
  const oldTree = manifest?.version === indexVersion ? manifest.tree : null;
  const { current, prior } = await githubQuery<{
    current: TreeResult['object']; prior?: TreeResult['object'];
  }>(searchTreesQuery, repository, token, {
    current: tree, prior: oldTree ?? tree, includePrior: Boolean(oldTree && oldTree !== tree),
  });
  if (current?.oid !== tree || !current.entries) throw new Error('Current editorial tree is unavailable.');
  const files = draftFiles(current.entries);
  const indexedTree = oldTree === tree ? current : prior;
  const indexedFiles = oldTree && indexedTree?.oid === oldTree && indexedTree.entries && draftFiles(indexedTree.entries);
  const result = (data: Pick<EditorialBatch, 'articles' | 'hubs' | 'collections'>, next?: number): DashboardResult => ({
    ...data, revision, nextCursor: next === undefined ? null : { tree, offset: next * EDITORIAL_BATCH_SIZE },
  });

  // Without compatible metadata, still search the live drafts in bounded batches.
  if (!manifest || !indexedFiles || indexedFiles.length !== manifest.count) {
    const start = page * EDITORIAL_DISPLAY_SIZE;
    const batch = files.slice(start, start + EDITORIAL_DISPLAY_SIZE);
    return result(await liveDraftSummaries(repository, token, actor, batch),
      start + batch.length < files.length ? page + 1 : undefined);
  }

  // The manifest is trusted only for the exact old tree. New or changed blobs
  // cannot use its search filters or assignments, even if their paths match.
  const oldByName = new Map(indexedFiles.map(file => [file.name, file.oid]));
  const currentByName = new Map(files.map(file => [file.name, file.oid]));
  const changed = files.filter(file => oldByName.get(file.name) !== file.oid);
  const unchanged = (file: TreeEntry) => currentByName.get(file.name) === file.oid;
  const deltaPages = Math.ceil(changed.length / EDITORIAL_DISPLAY_SIZE);
  const excluded = inaccessibleShards(manifest, actor) ?? new Set<number>();
  for (let i = 0; i < indexedFiles.length; i += EDITORIAL_BATCH_SIZE) {
    if (!indexedFiles.slice(i, i + EDITORIAL_BATCH_SIZE).some(unchanged)) excluded.add(i / EDITORIAL_BATCH_SIZE);
  }
  const candidates = editorialSearchCandidates(manifest.search, manifest.shards.length, search, Math.max(0, page - deltaPages), excluded,
    searchOptions(manifest, actor, search, status));

  // Check changed and new articles first, including new aliases and assignments.
  if (page < deltaPages) {
    const start = page * EDITORIAL_DISPLAY_SIZE;
    const next = page + 1 < deltaPages ? page + 1 : candidates[0] === undefined ? undefined : deltaPages + candidates[0];
    return result(await liveDraftSummaries(repository, token, actor, changed.slice(start, start + EDITORIAL_DISPLAY_SIZE)), next);
  }

  const selected = candidates[0];
  if (selected === undefined) return empty;
  const oldFiles = indexedFiles.slice(selected * EDITORIAL_BATCH_SIZE, (selected + 1) * EDITORIAL_BATCH_SIZE);
  const next = candidates[1] === undefined ? undefined : deltaPages + candidates[1];
  const shard = selected === invalidPage ? null : await readShard(repository, token, manifest, selected);
  const entries = verifiedShard(shard, manifest, selected);
  if (!entries || entries.some((entry, i) => entry.path !== `${editorialDirectory}/${oldFiles[i].name}`)) {
    // An unavailable or inconsistent shard is never an authorization source.
    return result(await liveDraftSummaries(repository, token, actor, oldFiles.filter(unchanged)), next);
  }
  // No shard header: filtered results are not a reusable full index shard.
  return result(authorizedEntries(entries.filter((_, i) => unchanged(oldFiles[i])), actor), next);
}

export async function loadEditorialBatch(
  actor: EditorialActor, cursor: EditorialBatch['nextCursor'], search = '', paged = false, cache?: CacheRequest, status?: string,
): Promise<DashboardResult | { liveTree: string } | null> {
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
  const filtering = Boolean(search || status);
  const initial = !cursor && !filtering;
  const expected = cache?.revision;
  const reconcile = initial && cache?.differential && expected?.startsWith(access + '.');
  const preferSnapshot = initial && !paged && cache?.preferSnapshot;
  const requiresMatch = !initial && !(cursor?.offset === 0 && !filtering && !paged);

  // A pinned offset of zero resumes a first-page index miss.
  if (!cursor || ((offset > 0 || paged || filtering) && Number.isInteger(page))) {
    const allDrafts = isUnrestrictedEditor(actor.roles);
    const userId = actor.userId;
    const mask = assignmentRoleMask(actor.roles);
    const assignedPath = !isScopedEditor(actor.roles) && mask && editorialUserId.test(userId)
      ? assignedDashboardPath(userId, mask) : null;
    const snapshotPath = allDrafts ? dashboardPath : assignedPath;
    const indexed = await githubQuery<TreeResult>(indexedBatchQuery, repository, token, {
      ...variables, shard: `${ref}:${shardPath(page)}`, includeShard: !filtering && !reconcile,
      dashboard: `${ref}:${snapshotPath ?? dashboardPath}`, includeDashboard: !cursor && !filtering && !paged && snapshotPath !== null,
    });
    assertPrivateBranch(indexed);
    if (cursor && cursor.tree !== indexed.object?.oid) return null;
    const revision = revisionFor(indexed);
    if (requiresMatch && expected && expected !== revision) return null;
    const unchanged = initial && expected === revision;
    if (unchanged && !preferSnapshot) return { revision, unchanged: true };
    const treeOid = indexed.object?.oid ?? null;
    const manifest = parseManifest(blobText(indexed.manifest), true);
    const current = manifest && manifest.tree === treeOid && (!filtering || manifest.version === indexVersion);
    const delta = manifest?.delta;
    if (allDrafts && initial && !paged && expected?.startsWith(access + '.') && manifest?.tree && treeOid &&
      !current && delta?.tree === treeOid && manifest.dashboard && manifest.dashboard === indexed.dashboard?.oid &&
      manifest.dashboard === cache?.dashboardBlob) {
      const { articles, collections } = authorizedEntries(delta.entries, actor);
      return { revision, patch: { articles, collections, removed: delta.removed } };
    }
    // A partial browser cache can upgrade when a rebuild finishes or a
    // previously unavailable snapshot becomes readable at the same revision.
    if (current && manifest.count && initial && !paged && (!reconcile || preferSnapshot || !allDrafts)) {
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
        if (dashboard) return { revision, dashboard, ...(allDrafts && { dashboardBlob: oid }) };
      }
    }
    if (unchanged) return { revision, unchanged: true };
    if (current) {
      // A full layout would make the browser queue shards skipped by the access index.
      const excluded = inaccessibleShards(manifest, actor, cache?.skip);
      if (reconcile && manifest.version === indexVersion && !excluded) {
        return { revision, layout: { tree: treeOid, shards: manifest.shards } };
      }
      if (offset >= manifest.count) return { revision, articles: [], hubs: [], nextCursor: null };
      const candidates = filtering || excluded
        ? editorialSearchCandidates(manifest.search, manifest.shards.length, search, page, excluded ?? cache?.skip,
          searchOptions(manifest, actor, search, status)) : null;
      const selectedPage = candidates ? candidates[0] : page;
      if (selectedPage === undefined) return { revision, articles: [], hubs: [], nextCursor: null };
      const oid = manifest.shards[selectedPage];
      const shard = !filtering && selectedPage === page && !reconcile
        ? indexed.shard : await readShard(repository, token, manifest, selectedPage);
      const selectedOffset = selectedPage * EDITORIAL_BATCH_SIZE;
      const entries = verifiedShard(shard, manifest, selectedPage);
      if (entries && treeOid) {
        const next = candidates
          ? (candidates[1] ?? manifest.shards.length) * EDITORIAL_BATCH_SIZE
          : offset + entries.length;
        return { revision, shard: oid, shardOffset: selectedOffset, ...authorizedEntries(entries, actor), nextCursor: next < manifest.count ? { tree: treeOid, offset: next } : null };
      }
      if (filtering) return searchWithoutCurrentIndex(repository, token, actor, treeOid, manifest, revision, search, selectedPage, selectedPage, status);
    }
    if (manifest?.delta?.tree === treeOid) return batchFromDelta(repository, token, actor, manifest, revision, search, page, filtering ? undefined : indexed.shard, status);
    if (filtering) return searchWithoutCurrentIndex(repository, token, actor, treeOid, manifest, revision, search, page, undefined, status);
    // Keep cold session verification and live Markdown parsing in separate requests.
    if (!cursor && treeOid) return { liveTree: treeOid };
  }

  const live = await githubQuery<TreeResult>(dashboardTreeQuery, repository, token, variables);
  assertPrivateBranch(live);
  const tree = live.object;
  if (cursor && cursor.tree !== tree?.oid) return null;
  const revision = revisionFor(live);
  if (requiresMatch && expected && expected !== revision) return null;
  if (initial && expected === revision) return { revision, unchanged: true };

  const entries = tree?.entries;
  if (!tree || !entries) return { revision, articles: [], hubs: [], nextCursor: null };

  // Walk Git tree order, looking one valid draft ahead to detect another page.
  const batch: TreeEntry[] = [];
  let available = 0;
  for (const entry of entries) {
    if (entry.type !== 'blob' || entry.mode !== 0o100644 || !draftFilename.test(entry.name) || !gitOid.test(entry.oid)) continue;
    if (available++ < offset) continue;
    if (batch.length === EDITORIAL_DISPLAY_SIZE) break;
    batch.push(entry);
  }
  const summaries = await liveDraftSummaries(repository, token, actor, batch);
  const nextOffset = offset + batch.length;
  return { revision, ...summaries, nextCursor: available > nextOffset ? { tree: tree.oid, offset: nextOffset } : null };
}

function assertPrivateBranch(result: TreeResult) {
  if (result.visibility !== 'PRIVATE') throw new Error('The editorial repository must be private.');
  if (!result.ref) throw new Error('The editorial branch is unavailable.');
}
