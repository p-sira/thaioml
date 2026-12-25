import { EDITORIAL_BATCH_SIZE, type ArticleData, type EditorialArticle, type EditorialCollectionMembership } from './editorial';
import { validEditorialSearchFilter } from './editorial-search';
import { editorialUserId } from './editorial-access';
import { articleSynonyms, validateArticleSynonyms } from './article-synonyms';

export const editorialDirectory = 'editorial';
export const indexDirectory = 'index';
export const manifestPath = `${indexDirectory}/manifest.json`;
export const dashboardPath = `${indexDirectory}/dashboard.json`;
export const scopedDashboardDirectory = `${indexDirectory}/scoped`;
export const scopedDashboardFields = ['editorial_division', 'editorial_section'] as const;
export type ScopedDashboardField = typeof scopedDashboardFields[number];
export const assignedDashboardDirectory = `${indexDirectory}/assigned`;
export const assignedDashboardPath = (userId: string, mask: number) => `${assignedDashboardDirectory}/${userId}/${mask}.json`;
export const indexVersion = 4;
export const gitOid = /^[a-f0-9]{40}$/;
export const draftFilename = /^[A-Za-z0-9][A-Za-z0-9_-]*\.md$/;
export const isEditorialDraftPath = (path: string) =>
  path.startsWith(`${editorialDirectory}/`) && draftFilename.test(path.slice(editorialDirectory.length + 1));
export const shardPath = (page: number) => `${indexDirectory}/${String(page).padStart(3, '0')}.json`;

const dashboardFields = [
  'title', 'review_status', 'abstract', 'active_author', 'assigned_editor',
  'assigned_student_reviewers', 'assigned_reviewers', 'authors', 'editors', 'contributor_names',
  'student_reviewers', 'reviewers', 'snomed_id', 'id', 'type', 'content_type', 'tags',
  'parents', 'editorial_division', 'editorial_section',
] as const satisfies readonly (keyof ArticleData)[];

export function dashboardMetadata(data: Record<string, unknown>) {
  const metadata: Record<string, unknown> = {};
  for (const key of dashboardFields) {
    if (Object.hasOwn(data, key)) metadata[key] = data[key];
  }
  const synonyms = articleSynonyms(data.synonyms);
  if (synonyms.length) metadata.synonyms = synonyms;
  return metadata as ArticleData & Record<string, unknown>;
}

export interface IndexEntry extends EditorialArticle {
  data: ArticleData & Record<string, unknown>;
  collection?: EditorialCollectionMembership;
}

export interface IndexDelta {
  tree: string | null;
  removed: string[];
  entries: IndexEntry[];
}

export const maxIndexDeltaEntries = 100;

export interface ShardAccess {
  assignments: Record<string, number>;
  divisions: string[];
  sections: string[];
}

export interface IndexManifest {
  version: number;
  tree: string | null;
  count: number;
  shards: string[];
  concepts?: string[][];
  dashboard?: string;
  dashboardFormat?: 1;
  search?: string[];
  shardStatuses?: string[][];
  scopedDashboards?: Record<ScopedDashboardField, Record<string, string>>;
  assignedDashboards?: Record<string, Record<string, string>>;
  shardAccess?: ShardAccess[];
  delta?: IndexDelta;
}

function validShardAccess(access: ShardAccess) {
  return access && strings(access.divisions) && strings(access.sections) &&
    access.assignments && typeof access.assignments === 'object' && !Array.isArray(access.assignments) &&
    Object.entries(access.assignments).every(([userId, mask]) => editorialUserId.test(userId) &&
      Number.isInteger(mask) && mask >= 1 && mask <= 7);
}

function validAssignedDashboards(value: unknown) {
  return value && typeof value === 'object' && !Array.isArray(value) &&
    Object.entries(value).every(([userId, masks]) => editorialUserId.test(userId) &&
      masks && typeof masks === 'object' && !Array.isArray(masks) &&
      Object.entries(masks).every(([mask, oid]) => /^[1-7]$/.test(mask) && typeof oid === 'string' && gitOid.test(oid)));
}

function validScopedDashboards(value: NonNullable<IndexManifest['scopedDashboards']>) {
  return value && typeof value === 'object' && scopedDashboardFields.every(field => {
    const snapshots = value[field];
    return snapshots && typeof snapshots === 'object' && !Array.isArray(snapshots) &&
      Object.values(snapshots).every(oid => typeof oid === 'string' && gitOid.test(oid));
  });
}

function validDelta(delta: IndexDelta) {
  if (!delta || (delta.tree !== null && (typeof delta.tree !== 'string' || !gitOid.test(delta.tree))) ||
    !Array.isArray(delta.removed) || !Array.isArray(delta.entries) ||
    delta.removed.length + delta.entries.length > maxIndexDeltaEntries ||
    !delta.removed.every(path => typeof path === 'string' && isEditorialDraftPath(path)) ||
    !delta.entries.every(validIndexEntry)) return false;
  const paths = [...delta.removed, ...delta.entries.map(entry => entry.path)];
  return new Set(paths).size === paths.length;
}

export function parseManifest(text: string | null, allowLegacy = false): IndexManifest | null {
  if (text === null) return null;
  try {
    const manifest = JSON.parse(text) as IndexManifest;
    if (!manifest || (manifest.version !== indexVersion && !(allowLegacy && manifest.version === 3)) || (manifest.tree !== null && (typeof manifest.tree !== 'string' || !gitOid.test(manifest.tree))) ||
      !Number.isSafeInteger(manifest.count) || manifest.count < 0 || !Array.isArray(manifest.shards) ||
      manifest.shards.length !== Math.ceil(manifest.count / EDITORIAL_BATCH_SIZE) ||
      !manifest.shards.every(oid => typeof oid === 'string' && gitOid.test(oid)) ||
      (manifest.search !== undefined && (!Array.isArray(manifest.search) || manifest.search.length !== manifest.shards.length ||
        !manifest.search.every(validEditorialSearchFilter))) ||
      (manifest.shardStatuses !== undefined && (!Array.isArray(manifest.shardStatuses) ||
        manifest.shardStatuses.length !== manifest.shards.length || !manifest.shardStatuses.every(strings))) ||
      (manifest.scopedDashboards !== undefined && !validScopedDashboards(manifest.scopedDashboards)) ||
      (manifest.dashboard !== undefined && (typeof manifest.dashboard !== 'string' || !gitOid.test(manifest.dashboard))) ||
      (manifest.dashboardFormat !== undefined && manifest.dashboardFormat !== 1) ||
      (manifest.assignedDashboards !== undefined && !validAssignedDashboards(manifest.assignedDashboards)) ||
      (manifest.shardAccess !== undefined && (!Array.isArray(manifest.shardAccess) ||
        manifest.shardAccess.length !== manifest.shards.length || !manifest.shardAccess.every(validShardAccess))) ||
      (manifest.delta !== undefined && (manifest.version !== indexVersion || !validDelta(manifest.delta))) ||
      (manifest.concepts !== undefined && (!Array.isArray(manifest.concepts) || manifest.concepts.length !== manifest.shards.length ||
        !manifest.concepts.every(ids => Array.isArray(ids) && ids.every(id => typeof id === 'string' && /^\d+$/.test(id)))))) return null;
    return manifest;
  } catch {
    return null;
  }
}

const strings = (value: unknown): value is string[] => Array.isArray(value) && value.every(item => typeof item === 'string');

function validIndexEntry(entry: IndexEntry) {
  return entry && typeof entry.path === 'string' && isEditorialDraftPath(entry.path) &&
    entry.data && typeof entry.data === 'object' && !Array.isArray(entry.data) &&
    validateArticleSynonyms(entry.data.synonyms) &&
    (entry.collection === undefined || entry.collection?.hubPath === entry.path &&
      strings(entry.collection.collection?.path) && strings(entry.collection.collection?.type) &&
      strings(entry.collection.targets));
}

export function parseShard(text: string, expectedCount: number): IndexEntry[] | null {
  try {
    const entries = JSON.parse(text) as IndexEntry[];
    if (!Array.isArray(entries) || entries.length !== expectedCount ||
      !entries.every(validIndexEntry)) return null;
    return entries;
  } catch {
    return null;
  }
}

export function indexJson(value: IndexManifest | IndexEntry[]) {
  return `${JSON.stringify(value)}\n`;
}
