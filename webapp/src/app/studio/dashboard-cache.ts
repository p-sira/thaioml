import { ARTICLE_STATUSES, EDITORIAL_BATCH_SIZE, type EditorialBatch } from '@/lib/editorial';
import { dashboardMetadata, gitOid, isEditorialDraftPath, maxIndexDeltaEntries } from '@/lib/editorial-index';
import { MAX_EDITORIAL_QUERY_LENGTH, normalizeEditorialSearch } from '@/lib/editorial-search';
import { studioRevision } from '@/lib/studio-index-protocol';

export type DraftPage = Required<Pick<EditorialBatch, 'articles' | 'collections'>> & { shard?: string };
type Cursor = EditorialBatch['nextCursor'];
export type DraftProgress = { pages: Record<number, DraftPage>; nextCursor: Cursor };
export type IndexLayout = { tree: string | null; shards: string[] };
export type DashboardCache = {
  revision: string;
  browse: DraftProgress;
  searchPages: DraftProgress['pages'];
  searches: Record<string, DraftProgress>;
  layout?: IndexLayout;
  dashboardBlob?: string;
  dashboardPatchPaths?: string[];
};

const storageKey = 'thaioml.studio.index';
const version = 2;
const searchLimit = 8;
const record = (value: unknown) => value !== null && typeof value === 'object' && !Array.isArray(value);
const strings = (value: unknown) => Array.isArray(value) && value.every(item => typeof item === 'string');
const safeOffset = (offset: number) => Number.isSafeInteger(offset) && offset >= 0;
const validOid = (value: unknown) => typeof value === 'string' && gitOid.test(value);
const validCursor = (cursor: Cursor) => cursor === null || Boolean(cursor && validOid(cursor.tree) && safeOffset(cursor.offset));

function validArticle(article: DraftPage['articles'][number]) {
  if (!article || typeof article.path !== 'string' || !isEditorialDraftPath(article.path) || !record(article.data)) return false;
  const allowed = dashboardMetadata({ ...article.data });
  return Object.entries(article.data).every(([key, value]) => {
    if (!Object.hasOwn(allowed, key)) return false;
    if (key === 'contributor_names') return record(value) && Object.values(value).every(label => typeof label === 'string');
    if (key === 'id' || key === 'snomed_id') return typeof value === 'string' || typeof value === 'number';
    if (['tags', 'parents', 'synonyms', 'authors', 'editors', 'student_reviewers', 'reviewers'].includes(key)) return strings(value);
    if (['editorial_division', 'editorial_section', 'assigned_reviewers', 'assigned_student_reviewers'].includes(key)) {
      return typeof value === 'string' || strings(value);
    }
    return typeof value === 'string';
  });
}

function validPage(page: DraftPage) {
  return record(page) && (page.shard === undefined || validOid(page.shard)) &&
    Array.isArray(page.articles) && page.articles.every(validArticle) &&
    Array.isArray(page.collections) && page.collections.every(item =>
      item && page.articles.some(article => article.path === item.hubPath) &&
      strings(item.collection?.path) && strings(item.collection?.type) && strings(item.targets));
}

function validPages(pages: DraftProgress['pages']): boolean {
  return record(pages) && Object.entries(pages).every(([offset, page]) => /^(0|[1-9]\d*)$/.test(offset) &&
      safeOffset(Number(offset)) && validPage(page));
}

function validProgress(progress: DraftProgress): boolean {
  return record(progress) && validCursor(progress.nextCursor) && validPages(progress.pages);
}

export function validLayout(layout: IndexLayout): boolean {
  return record(layout) && Array.isArray(layout.shards) && layout.shards.every(validOid) &&
    (validOid(layout.tree) || (layout.tree === null && layout.shards.length === 0));
}

export function clearDashboardCache() {
  try { window.sessionStorage.removeItem(storageKey); } catch { /* Storage is optional. */ }
}

const statusSearchPrefix = (status: string) => `Status=${status}:`;
const statusSearchPrefixes = ARTICLE_STATUSES.map(([status]) => statusSearchPrefix(status));

export function dashboardSearchKey(query: string, status?: string) {
  return status ? statusSearchPrefix(status) + query : query;
}

function validSearchKey(key: string) {
  const prefix = statusSearchPrefixes.find(prefix => key.startsWith(prefix));
  const query = prefix ? key.slice(prefix.length) : key;
  return Boolean(prefix || query) && query.length <= MAX_EDITORIAL_QUERY_LENGTH && query === normalizeEditorialSearch(query);
}

export function readDashboardCache(viewer: string): DashboardCache | undefined {
  try {
    const contents = window.sessionStorage.getItem(storageKey);
    if (!contents) return;
    const entry = JSON.parse(contents);
    const cache: DashboardCache = entry.cache;
    if (entry.version === version && entry.viewer === viewer && cache && typeof cache.revision === 'string' &&
      studioRevision.test(cache.revision) && validProgress(cache.browse) && validPages(cache.searchPages) &&
      (cache.dashboardBlob === undefined || (validOid(cache.dashboardBlob) && cache.browse.nextCursor === null)) &&
      (cache.dashboardPatchPaths === undefined || (cache.dashboardBlob && strings(cache.dashboardPatchPaths) &&
        cache.dashboardPatchPaths.length <= maxIndexDeltaEntries && cache.dashboardPatchPaths.every(isEditorialDraftPath))) &&
      (cache.layout === undefined || validLayout(cache.layout)) && record(cache.searches) &&
      Object.entries(cache.searches).length <= searchLimit && Object.entries(cache.searches).every(([query, progress]) =>
        validSearchKey(query) && validProgress(progress))) return cache;
  } catch {
    // An unreadable cache follows the same path as an incompatible version.
  }
  clearDashboardCache();
}

export function saveDashboardCache(viewer: string, cache: DashboardCache) {
  if (!validProgress(cache.browse) || !validPages(cache.searchPages) || !Object.values(cache.searches).every(validProgress)) return;
  try {
    window.sessionStorage.setItem(storageKey, JSON.stringify({ version, viewer, cache }));
  } catch {
    // Keep the last successfully saved revision or batch if the tab runs out of space.
  }
}

export function rememberSearch(cache: DashboardCache, query: string, progress: DraftProgress) {
  const searches = Object.entries(cache.searches).filter(([key]) => key !== query);
  searches.push([query, progress]);
  return Object.fromEntries(searches.slice(-searchLimit));
}

export function flattenPages(pages: DraftProgress['pages']): DraftPage {
  const entries = Object.values(pages);
  return {
    articles: [...new Map(entries.flatMap(page => page.articles.map(article => [article.path, article] as const))).values()],
    collections: [...new Map(entries.flatMap(page => page.collections.map(item => [item.hubPath, item] as const))).values()],
  };
}

export function nextMissingPage(layout: IndexLayout, pages: DraftProgress['pages'], from = 0): Cursor {
  for (let offset = from; offset < layout.shards.length * EDITORIAL_BATCH_SIZE; offset += EDITORIAL_BATCH_SIZE) {
    if (pages[offset]?.shard !== layout.shards[Math.floor(offset / EDITORIAL_BATCH_SIZE)]) return { tree: layout.tree!, offset };
  }
  return null;
}

export function reconcilePages(previous: DraftProgress['pages'], layout: IndexLayout): DraftProgress['pages'] {
  const byShard = new Map(Object.values(previous).filter(page => page.shard).map(page => [page.shard, page]));
  return Object.fromEntries(layout.shards.flatMap((oid, index) => {
    const page = byShard.get(oid);
    return page ? [[index * EDITORIAL_BATCH_SIZE, page]] : [];
  }));
}
