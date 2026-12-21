import { EDITORIAL_BATCH_SIZE, editorialConcept, type EditorialBatch } from './editorial';
import { assignmentRoles, canAccessEditorialMetadata, name, names } from './editorial-access';
import { editorialFolderValues } from './editorial-folders';
import { editorialSearchFilter } from './editorial-search';
import { articleSynonyms } from './article-synonyms';
import { conceptId } from './terminology';
import {
  assignedDashboardPath, dashboardMetadata, dashboardPath, editorialDirectory, indexJson, indexVersion, manifestPath, parseShard, shardPath,
  scopedDashboardDirectory, scopedDashboardFields, type ScopedDashboardField, type IndexEntry, type IndexManifest, type ShardAccess,
} from './editorial-index';
import { draftSummary } from './editorial-summary';
import { editorialCollectionMembership } from './editorial-collections';
import { gitBlobSha } from './git-blob';

export interface DraftTree {
  oid: string | null;
  files: { name: string; oid: string }[];
}

interface PriorIndex {
  tree: DraftTree;
  manifest: IndexManifest;
  readShards(pages: number[]): Promise<Map<number, string>>;
}

export type IndexChange = { path: string; content: string | null };

interface IndexWorkLimit {
  pages: number;
  drafts: number;
}

export function scopedDashboardPath(field: ScopedDashboardField, label: string) {
  return `${scopedDashboardDirectory}/${field}/${gitBlobSha(Buffer.from(label))}.json`;
}

export function indexShardAccess(entries: IndexEntry[]): ShardAccess {
  const assignments: ShardAccess['assignments'] = {};
  const divisions = new Set<string>();
  const sections = new Set<string>();
  for (const { data } of entries) {
    const author = name(data.active_author);
    const usersByRole = {
      author: author ? [author] : [],
      student_reviewer: names(data.assigned_student_reviewers),
      reviewer: names(data.assigned_reviewers),
    };
    for (const [index, role] of assignmentRoles.entries()) {
      for (const userId of usersByRole[role]) assignments[userId] = (assignments[userId] ?? 0) | (1 << index);
    }
    for (const label of editorialFolderValues(data.editorial_division)) divisions.add(label.toLowerCase());
    for (const label of editorialFolderValues(data.editorial_section)) sections.add(label.toLowerCase());
  }
  return { assignments, divisions: [...divisions], sections: [...sections] };
}

export function buildEditorialDashboards(entries: IndexEntry[], shards: string[]) {
  const files = new Map<string, string>();
  const pages = new Map(entries.map((entry, position) => [entry.path, Math.floor(position / EDITORIAL_BATCH_SIZE)]));
  const write = (path: string, visible: IndexEntry[]) => {
    const dashboard: EditorialBatch = {
      articles: visible.map(({ path, data }) => ({ path, data: dashboardMetadata(data) })),
      collections: visible.flatMap(({ collection }) => collection ? [collection] : []),
      hubs: [],
      nextCursor: null,
      index: { shards, pages: visible.map(entry => pages.get(entry.path)!) },
    };
    const content = `${JSON.stringify(dashboard)}\n`;
    files.set(path, content);
    return gitBlobSha(Buffer.from(content));
  };

  const byUser = new Map<string, IndexEntry[]>();
  for (const entry of entries) {
    const { active_author, assigned_student_reviewers, assigned_reviewers } = entry.data;
    const userIds = new Set([name(active_author), ...names(assigned_student_reviewers), ...names(assigned_reviewers)]);
    userIds.delete('');
    for (const userId of userIds) {
      const assigned = byUser.get(userId) ?? [];
      assigned.push(entry);
      byUser.set(userId, assigned);
    }
  }

  const assignedDashboards = Object.fromEntries([...byUser].map(([userId, assigned]) => {
    const snapshots: Record<string, string> = {};
    for (let mask = 1; mask < (1 << assignmentRoles.length); mask++) {
      const roles = assignmentRoles.filter((_, index) => mask & (1 << index));
      const visible = assigned.filter(({ data }) => canAccessEditorialMetadata(data, { userId, roles }));
      if (visible.length) snapshots[mask] = write(assignedDashboardPath(userId, mask), visible);
    }
    return [userId, snapshots];
  }));
  const scopedDashboards = Object.fromEntries(scopedDashboardFields.map(field => {
    const groups = new Map<string, IndexEntry[]>();
    for (const entry of entries) {
      const labels = new Set(editorialFolderValues(entry.data[field]).map(label => label.toLowerCase()));
      for (const label of labels) {
        const group = groups.get(label) ?? [];
        group.push(entry);
        groups.set(label, group);
      }
    }
    return [field, Object.fromEntries([...groups].map(([label, group]) =>
      [label, write(scopedDashboardPath(field, label), group)]))];
  })) as NonNullable<IndexManifest['scopedDashboards']>;
  return { files, scopedDashboards, dashboard: write(dashboardPath, entries), assignedDashboards };
}

export function indexedDraft(path: string, content: string): IndexEntry {
  const { article, hub } = draftSummary(path, content);
  const collection = hub && editorialCollectionMembership(article, hub.body);
  return collection ? { ...article, collection } : article;
}

export function indexShardStatuses(entries: IndexEntry[]) {
  return [...new Set(entries.flatMap(({ data }) => data.review_status ? [data.review_status] : []))].sort();
}

export async function buildEditorialIndex(
  tree: DraftTree,
  readDrafts: (files: DraftTree['files']) => Promise<string[]>,
  previous?: PriorIndex,
  limit?: IndexWorkLimit,
): Promise<IndexChange[]> {
  const shards: string[] = [];
  const concepts: string[][] = [];
  const search: string[] = [];
  const shardStatuses: (string[] | undefined)[] = [];
  const shardAccess = Array.from({ length: Math.ceil(tree.files.length / EDITORIAL_BATCH_SIZE) },
    (): ShardAccess | undefined => undefined);
  const changes: IndexChange[] = [];
  const changedPages: { page: number; files: DraftTree['files'] }[] = [];
  const priorPages = new Set<number>();
  const reusable = previous && previous.manifest.version === indexVersion && previous.manifest.tree === previous.tree.oid && previous.manifest.count === previous.tree.files.length
    ? previous : undefined;
  const oldPositions = new Map(reusable?.tree.files.map((file, offset) => [file.name, { oid: file.oid, offset }]));

  for (let offset = 0; offset < tree.files.length; offset += EDITORIAL_BATCH_SIZE) {
    const page = offset / EDITORIAL_BATCH_SIZE;
    const files = tree.files.slice(offset, offset + EDITORIAL_BATCH_SIZE);
    const oldLength = Math.min(EDITORIAL_BATCH_SIZE, (reusable?.tree.files.length ?? 0) - offset);
    if (reusable?.manifest.search && reusable.manifest.concepts && oldLength === files.length && files.every(({ name, oid }, index) => {
      const old = oldPositions.get(name);
      return old?.oid === oid && old.offset === offset + index;
    })) {
      search[page] = reusable.manifest.search[page];
      shardStatuses[page] = reusable.manifest.shardStatuses?.[page];
      shards[page] = reusable.manifest.shards[page];
      concepts[page] = reusable.manifest.concepts[page];
      shardAccess[page] = reusable.manifest.shardAccess?.[page];
      continue;
    }
    changedPages.push({ page, files });
    // A large insertion, deletion or stale index can shift every later shard.
    // Leave full regeneration to the offline workflow; Studio can record a
    // tree-bound delta when the staged draft changes are known.
    if (limit && changedPages.length > limit.pages) return [];
    if (reusable) {
      for (const { name, oid } of files) {
        const old = oldPositions.get(name);
        if (old?.oid === oid) priorPages.add(Math.floor(old.offset / EDITORIAL_BATCH_SIZE));
      }
    }
  }

  const summaries = new Map<string, IndexEntry>();
  if (reusable && priorPages.size) {
    const previousShards = await reusable.readShards([...priorPages]);
    for (const [page, text] of previousShards) {
      if (gitBlobSha(Buffer.from(text)) !== reusable.manifest.shards[page]) continue;
      const offset = page * EDITORIAL_BATCH_SIZE;
      const oldFiles = reusable.tree.files.slice(offset, offset + EDITORIAL_BATCH_SIZE);
      const entries = parseShard(text, oldFiles.length);
      if (!entries || entries.some((entry, index) => entry.path !== `${editorialDirectory}/${oldFiles[index].name}`)) continue;
      for (const [index, entry] of entries.entries()) summaries.set(oldFiles[index].name, entry);
    }
  }

  // Bootstrap and recovery use the same producer as ordinary saves. Normal
  // saves read just the changed draft, since unchanged entries are reusable.
  const missing = changedPages.flatMap(({ files }) => files.filter(file => !summaries.has(file.name) ||
    oldPositions.get(file.name)?.oid !== file.oid));
  if (limit && missing.length > limit.drafts) return [];
  const contents = await readDrafts(missing);
  if (contents.length !== missing.length) throw new Error('GitHub returned incomplete editorial drafts.');
  for (const [index, file] of missing.entries()) {
    summaries.set(file.name, indexedDraft(`${editorialDirectory}/${file.name}`, contents[index]));
  }

  for (const { page, files } of changedPages) {
    const entries = files.map(file => {
      const entry = summaries.get(file.name);
      if (!entry) throw new Error('Missing editorial metadata.');
      return entry;
    });
    const terms = entries.flatMap(({ path, data }) => [
      data.title ?? '', path.slice(editorialDirectory.length + 1), editorialConcept(data), ...articleSynonyms(data.synonyms),
    ]);
    search[page] = editorialSearchFilter(terms, entries.some(entry => entry.collection !== undefined));
    const content = indexJson(entries);
    shardAccess[page] = indexShardAccess(entries);
    shardStatuses[page] = indexShardStatuses(entries);
    concepts[page] = [...new Set(entries.flatMap(entry => {
      const id = conceptId(editorialConcept(entry.data));
      return id ? [id] : [];
    }))];
    const oid = gitBlobSha(Buffer.from(content));
    shards[page] = oid;
    changes.push({ path: shardPath(page), content });
  }
  for (let page = shards.length; page < (previous?.manifest.shards.length ?? 0); page++) {
    changes.push({ path: shardPath(page), content: null });
  }
  // Snapshots depend on the ordered summaries, including their assignments
  // and collection memberships. A draft body edit can leave all of them intact.
  const current = reusable && shards.length === reusable.manifest.shards.length &&
    shards.every((oid, page) => oid === reusable.manifest.shards[page]) ? reusable.manifest : undefined;
  changes.push({ path: manifestPath, content: indexJson({
    version: indexVersion, tree: tree.oid, count: tree.files.length, shards, concepts, search,
    shardStatuses: shardStatuses.every(statuses => statuses !== undefined) ? shardStatuses : undefined,
    shardAccess: shardAccess.every(access => access !== undefined) ? shardAccess : undefined,
    dashboard: current?.dashboard, assignedDashboards: current?.assignedDashboards, scopedDashboards: current?.scopedDashboards,
    dashboardFormat: current?.dashboardFormat,
  }) });
  return changes;
}
