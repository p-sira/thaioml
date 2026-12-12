import { EDITORIAL_BATCH_SIZE, type ArticleData, type EditorialArticle, type EditorialCollectionMembership } from './editorial';

export const editorialDirectory = 'webapp/content/docs/editorial';
export const indexDirectory = 'webapp/content/index';
export const manifestPath = `${indexDirectory}/manifest.json`;
export const dashboardPath = `${indexDirectory}/dashboard.json`;
export const indexVersion = 1;
export const gitOid = /^[a-f0-9]{40}$/;
export const draftFilename = /^[A-Za-z0-9][A-Za-z0-9_-]*\.md$/;
export const shardPath = (page: number) => `${indexDirectory}/${String(page).padStart(3, '0')}.json`;

const dashboardFields = [
  'title', 'review_status', 'abstract', 'active_author', 'assigned_editor',
  'assigned_student_reviewers', 'assigned_reviewers', 'authors', 'editors',
  'student_reviewers', 'reviewers', 'snomed_id', 'id', 'type', 'specialty', 'tags',
  'parents', 'editorial_division', 'editorial_section',
] as const satisfies readonly (keyof ArticleData)[];

export function dashboardMetadata(data: Record<string, unknown>) {
  const metadata: Record<string, unknown> = {};
  for (const key of dashboardFields) {
    if (Object.hasOwn(data, key)) metadata[key] = data[key];
  }
  return metadata as ArticleData & Record<string, unknown>;
}

export interface IndexEntry extends EditorialArticle {
  data: ArticleData & Record<string, unknown>;
  collection?: EditorialCollectionMembership;
}

export interface IndexManifest {
  version: number;
  tree: string | null;
  count: number;
  shards: string[];
  concepts?: string[][];
  dashboard?: string;
}

export function parseManifest(text: string | null): IndexManifest | null {
  if (text === null) return null;
  try {
    const manifest = JSON.parse(text) as IndexManifest;
    if (manifest?.version !== indexVersion || (manifest.tree !== null && (typeof manifest.tree !== 'string' || !gitOid.test(manifest.tree))) ||
      !Number.isSafeInteger(manifest.count) || manifest.count < 0 || !Array.isArray(manifest.shards) ||
      manifest.shards.length !== Math.ceil(manifest.count / EDITORIAL_BATCH_SIZE) ||
      !manifest.shards.every(oid => typeof oid === 'string' && gitOid.test(oid)) ||
      (manifest.dashboard !== undefined && (typeof manifest.dashboard !== 'string' || !gitOid.test(manifest.dashboard))) ||
      (manifest.concepts !== undefined && (!Array.isArray(manifest.concepts) || manifest.concepts.length !== manifest.shards.length ||
        !manifest.concepts.every(ids => Array.isArray(ids) && ids.every(id => typeof id === 'string' && /^\d+$/.test(id)))))) return null;
    return manifest;
  } catch {
    return null;
  }
}

const strings = (value: unknown): value is string[] => Array.isArray(value) && value.every(item => typeof item === 'string');

export function parseShard(text: string, expectedCount: number): IndexEntry[] | null {
  try {
    const entries = JSON.parse(text) as IndexEntry[];
    if (!Array.isArray(entries) || entries.length !== expectedCount ||
      !entries.every(entry => entry && typeof entry.path === 'string' &&
        entry.path.startsWith(`${editorialDirectory}/`) && draftFilename.test(entry.path.slice(editorialDirectory.length + 1)) &&
        entry.data && typeof entry.data === 'object' && !Array.isArray(entry.data) &&
        (entry.collection === undefined || entry.collection?.hubPath === entry.path &&
          strings(entry.collection.collection?.path) && strings(entry.collection.collection?.type) &&
          strings(entry.collection.targets)))) return null;
    return entries;
  } catch {
    return null;
  }
}

export function indexJson(value: IndexManifest | IndexEntry[]) {
  return `${JSON.stringify(value)}\n`;
}
