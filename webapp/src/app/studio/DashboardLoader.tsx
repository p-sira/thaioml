'use client';

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { contentEvent } from '@/lib/studio-version';
import { studioDashboardChangeKey } from '@/lib/studio-dashboard-events';
import { applyEditorialCollections, EDITORIAL_BATCH_SIZE, type EditorialBatch } from '@/lib/editorial';
import { isScopedEditor } from '@/lib/editorial-access';
import { dashboardMetadata, gitOid } from '@/lib/editorial-index';
import { normalizeEditorialSearch } from '@/lib/editorial-search';
import { dashboardBlobHeader, studioRevision, type DashboardSnapshotPatch } from '@/lib/studio-index-protocol';
import DashboardClient, { type DashboardClientProps } from './DashboardClient';
import {
  clearDashboardCache, dashboardSearchKey, flattenPages, nextMissingPage, readDashboardCache, reconcilePages,
  rememberSearch, saveDashboardCache, validLayout, type DashboardCache, type DraftPage, type DraftProgress, type IndexLayout,
} from './dashboard-cache';

const endpoint = '/api/studio/articles';
const emptyPage: DraftPage = { articles: [], collections: [] };

async function draftPage(batch: EditorialBatch): Promise<DraftPage> {
  const articles = batch.articles.map(({ path, data }) => ({ path, data: dashboardMetadata({ ...data }) }));
  const collections = (batch.collections ?? []).map(({ collection, hubPath, targets }) => ({
    collection: { path: collection.path, type: collection.type }, hubPath, targets,
  }));
  if (batch.hubs.length) {
    const { editorialCollectionMembership } = await import('@/lib/editorial-collections');
    const articlesByPath = new Map(articles.map(article => [article.path, article]));
    for (const hub of batch.hubs) {
      const article = articlesByPath.get(hub.path);
      const membership = article && editorialCollectionMembership(article, hub.body);
      if (membership) collections.push(membership);
    }
  }
  return { articles, collections };
}

async function snapshotProgress(batches: EditorialBatch[]): Promise<DraftProgress> {
  const pages = await Promise.all(batches.map(draftPage));
  const shards = batches[0]?.index?.shards;
  if (!shards || !shards.every(oid => gitOid.test(oid)) ||
    !batches.every(({ index, articles }) => index && index.shards.join() === shards.join() &&
      index.pages.length === articles.length && index.pages.every(page => Number.isInteger(page) && page >= 0 && page < shards.length))) {
    return { pages: { 0: flattenPages(pages) }, nextCursor: null };
  }
  const grouped = shards.map(shard => ({ shard, articles: [], collections: [] }) as DraftPage);
  for (const [part, batch] of batches.entries()) {
    const memberships = new Map(pages[part].collections.map(item => [item.hubPath, item]));
    for (const [i, article] of pages[part].articles.entries()) {
      const page = grouped[batch.index!.pages[i]];
      page.articles.push(article);
      const membership = memberships.get(article.path);
      if (membership) page.collections.push(membership);
    }
  }
  return {
    pages: Object.fromEntries(grouped.map((page, i) => [i * EDITORIAL_BATCH_SIZE, { ...flattenPages([page]), shard: page.shard }])),
    nextCursor: null,
  };
}

async function patchedSnapshotProgress(previous: DraftProgress, changes: DashboardSnapshotPatch): Promise<DraftProgress> {
  const base = flattenPages(previous.pages);
  const updated = await draftPage({ ...changes, hubs: [], nextCursor: null });
  const superseded = new Set([...changes.removed, ...updated.articles.map(article => article.path)]);
  const page = {
    articles: [...updated.articles, ...base.articles.filter(article => !superseded.has(article.path))],
    collections: [...updated.collections, ...base.collections.filter(item => !superseded.has(item.hubPath))],
  };
  return { pages: { 0: page }, nextCursor: null };
}

function patchedPaths(patch: DashboardSnapshotPatch) {
  return new Set([...patch.removed, ...patch.articles.map(article => article.path)]);
}

function batchUrl(cursor: EditorialBatch['nextCursor'], query = '', paged = false, status?: string) {
  const params = new URLSearchParams();
  if (query) params.set('q', query);
  if (status) params.set('status', status);
  if (cursor) {
    params.set('tree', cursor.tree);
    params.set('offset', String(cursor.offset));
  }
  if (paged) params.set('paged', '1');
  return params.size ? `${endpoint}?${params}` : endpoint;
}

function revisionHeaders(revision?: string): Record<string, string> {
  return revision ? { 'X-Studio-Revision': revision } : {};
}

function indexedPage(response: Response, fallbackOffset?: number) {
  const shard = response.headers?.get('X-Studio-Shard');
  const rawOffset = response.headers?.get('X-Studio-Offset');
  const offset = rawOffset && /^\d+$/.test(rawOffset) ? Number(rawOffset) : fallbackOffset;
  if (shard && gitOid.test(shard) && offset !== undefined &&
    Number.isSafeInteger(offset) && offset % EDITORIAL_BATCH_SIZE === 0) return { shard, offset };
}

export default function DashboardLoader(props: Omit<DashboardClientProps, 'articles' | 'pagination' | 'publishedArticles' | 'publishedLoading' | 'retryPublished'>) {
  const [cache, setCache] = useState<DashboardCache>();
  const current = useRef<DashboardCache | undefined>(undefined);
  const [publishedArticles, setPublishedArticles] = useState<EditorialBatch['articles']>([]);
  const [publishedLoading, setPublishedLoading] = useState(props.isEditor);
  const [publishedError, setPublishedError] = useState(false);
  const [browseStatus, setBrowseStatus] = useState<'loading' | 'refreshing' | 'idle'>('loading');
  const loading = browseStatus === 'loading';
  const [failedBrowse, setFailedBrowse] = useState<'initial' | 'more' | 'background'>();
  const error = Boolean(failedBrowse);
  const [{ query, status }, setFilters] = useState<{ query: string; status?: string }>({ query: '' });
  const [searchState, setSearchState] = useState<{ query: string; loading: boolean; error: boolean }>();
  const [searchRecovery, setSearchRecovery] = useState<'refreshing' | 'failed'>();
  const rejectedSearchRevision = useRef<string | undefined>(undefined);
  const browseRequest = useRef<AbortController | null>(null);
  const searchRequest = useRef<AbortController | null>(null);
  const pendingRefresh = useRef(false);
  const viewer = props.currentUser;
  const { isEditor } = props;
  const scoped = Boolean(props.actor && isScopedEditor(props.actor.roles));
  const assignmentOnly = !props.isEditor && !props.isAdmin;

  const commit = useCallback((next: DashboardCache, persist = true) => {
    if (rejectedSearchRevision.current !== undefined && rejectedSearchRevision.current !== next.revision) {
      rejectedSearchRevision.current = undefined;
      setSearchRecovery(undefined);
    }
    current.current = next;
    setCache(next);
    if (persist && studioRevision.test(next.revision)) saveDashboardCache(viewer, next);
  }, [viewer]);

  const loadBrowse = useCallback(async function loadBrowse(mode: 'initial' | 'more' | 'background', refill?: { before: number; remaining: number }) {
    if (browseRequest.current || (mode === 'more' && !current.current?.browse.nextCursor)) return;
    const controller = new AbortController();
    const { signal } = controller;
    browseRequest.current = controller;
    const initial = mode !== 'more';
    const background = mode === 'background' && current.current !== undefined;
    const clearDrafts = () => {
      searchRequest.current?.abort();
      searchRequest.current = null;
      rejectedSearchRevision.current = undefined;
      current.current = undefined;
      setCache(undefined);
      setSearchState(undefined);
      setSearchRecovery(undefined);
    };
    if (initial && !background) clearDrafts();
    setBrowseStatus(status => background && status !== 'loading' ? 'refreshing' : 'loading');
    setFailedBrowse(undefined);
    let refresh = false;
    let resume: typeof refill;
    try {
      const previous = initial && !background ? readDashboardCache(viewer) : current.current;
      const cursor = initial ? null : previous?.browse.nextCursor ?? null;
      const headers = revisionHeaders(previous?.revision);
      if (initial && previous?.dashboardBlob) headers[dashboardBlobHeader] = previous.dashboardBlob;
      if (initial && previous && [...Object.values(previous.browse.pages), ...Object.values(previous.searchPages)].some(page => page.shard)) {
        headers['X-Studio-Shards'] = '1';
      }
      if (initial && previous?.browse.nextCursor) headers['X-Studio-Snapshot'] = '1';
      const response = await fetch(batchUrl(cursor, '', Boolean(cursor && previous?.layout)), {
        signal, ...(Object.keys(headers).length ? { headers } : {}),
      });
      if (signal.aborted) return;
      if (response.status === 204 && initial && previous && response.headers.get('X-Studio-Revision') === previous.revision) {
        if (!background) commit(previous, false);
        return;
      }
      if (response.status === 409 && !initial) {
        refresh = true;
        return;
      }
      let effective = response;
      const checkResponse = () => {
        const revision = effective.headers?.get('X-Studio-Revision');
        if (effective.status === 401 || effective.status === 403 ||
          (background && revision && revision.split('.')[0] !== previous?.revision.split('.')[0])) {
          clearDashboardCache();
          clearDrafts();
        }
        if (!effective.ok) throw new Error('Unable to load articles.');
      };
      checkResponse();
      let batch: EditorialBatch | EditorialBatch[] | { patch: DashboardSnapshotPatch } | { layout: IndexLayout };
      try {
        batch = await response.json();
      } catch (error) {
        if (signal.aborted || !initial || !scoped) throw error;
        effective = await fetch(batchUrl(null, '', true), { signal });
        if (signal.aborted) return;
        checkResponse();
        batch = await effective.json();
      }
      if ('patch' in batch && previous?.dashboardPatchPaths) {
        const paths = patchedPaths(batch.patch);
        // A cumulative delta can update the patched cache only if it accounts
        // for every path that differs from the original snapshot.
        if (!previous.dashboardPatchPaths.every(path => paths.has(path))) {
          effective = await fetch(endpoint, { signal });
          if (signal.aborted) return;
          checkResponse();
          batch = await effective.json();
          if ('patch' in batch) throw new Error('Unexpected dashboard patch.');
        }
      }
      if (signal.aborted) return;
      const revision = effective.headers?.get('X-Studio-Revision') ?? '';
      if (background && rejectedSearchRevision.current !== undefined &&
        (!studioRevision.test(revision) || revision === rejectedSearchRevision.current)) return;
      if (!initial && previous?.revision && revision !== previous.revision) {
        refresh = true;
        return;
      }
      if (initial) setSearchState(undefined);
      if ('patch' in batch) {
        if (!initial || !previous?.dashboardBlob || !studioRevision.test(revision) ||
          revision.split('.')[0] !== previous.revision.split('.')[0]) throw new Error('Invalid dashboard patch.');
        const browse = await patchedSnapshotProgress(previous.browse, batch.patch);
        if (!signal.aborted) commit({
          revision, browse, searchPages: {}, searches: {}, dashboardBlob: previous.dashboardBlob,
          dashboardPatchPaths: [...patchedPaths(batch.patch)],
        });
        return;
      }
      if ('layout' in batch) {
        if (!initial || !previous || !validLayout(batch.layout) || !studioRevision.test(revision) ||
          revision.split('.')[0] !== previous.revision.split('.')[0]) throw new Error('Invalid index layout.');
        // Search can finish while the background revision check is in flight.
        const latest = current.current ?? previous;
        const pages = reconcilePages(latest.browse.pages, batch.layout);
        const browse = { pages, nextCursor: nextMissingPage(batch.layout, pages) };
        const searchPages = reconcilePages(latest.searchPages, batch.layout);
        commit({ revision, browse, searchPages, searches: {}, layout: batch.layout });
        // Refresh a few gaps in the previously loaded range without advancing ordinary browsing.
        const before = latest.browse.nextCursor?.offset ?? batch.layout.shards.length * EDITORIAL_BATCH_SIZE;
        if (browse.nextCursor && browse.nextCursor.offset < before) resume = { before, remaining: 4 };
        return;
      }
      if (initial) clearDashboardCache();
      const blob = effective.headers?.get(dashboardBlobHeader);
      const dashboardBlob = blob && gitOid.test(blob) ? blob : undefined;
      if (Array.isArray(batch) || batch.index || dashboardBlob) {
        const browse = await snapshotProgress(Array.isArray(batch) ? batch : [batch]);
        if (!signal.aborted) commit({ revision, browse, searchPages: {}, searches: {}, dashboardBlob });
        return;
      }
      const page = await draftPage(batch);
      if (signal.aborted) return;
      const indexed = indexedPage(effective, cursor?.offset ?? 0);
      if (indexed) page.shard = indexed.shard;
      const active = initial ? undefined : current.current;
      const pages = { ...active?.browse.pages, [indexed?.offset ?? cursor?.offset ?? 0]: page };
      const layout = active?.layout;
      const nextCursor = layout && batch.nextCursor && batch.nextCursor.offset % EDITORIAL_BATCH_SIZE === 0
        ? nextMissingPage(layout, pages, batch.nextCursor.offset) : batch.nextCursor;
      commit({ revision, browse: { pages, nextCursor }, searchPages: active?.searchPages ?? {}, searches: active?.searches ?? {}, layout });
      if (refill && refill.remaining > 1 && nextCursor && nextCursor.offset < refill.before) {
        resume = { ...refill, remaining: refill.remaining - 1 };
      }
    } catch {
      if (!signal.aborted) setFailedBrowse(current.current ? mode : 'initial');
    } finally {
      if (browseRequest.current === controller) {
        browseRequest.current = null;
        if (refresh || (!resume && pendingRefresh.current)) {
          pendingRefresh.current = false;
          void loadBrowse('background');
        } else if (resume) void loadBrowse('more', resume);
        else if (!signal.aborted) {
          if (background && rejectedSearchRevision.current !== undefined) setSearchRecovery('failed');
          setBrowseStatus('idle');
        }
      }
    }
  }, [commit, scoped, viewer]);

  const refreshInBackground = useCallback(() => {
    if (browseRequest.current) pendingRefresh.current = true;
    else void loadBrowse('background');
  }, [loadBrowse]);

  const publishedRequest = useRef<AbortController | null>(null);
  const loadPublished = useCallback(async () => {
    if (!isEditor) return;
    publishedRequest.current?.abort();
    const controller = new AbortController();
    publishedRequest.current = controller;
    const { signal } = controller;
    try {
      const response = await fetch('/studio-articles.json', { signal, cache: 'no-cache' });
      if (!response.ok) throw new Error('Unable to load published articles.');
      const articles: EditorialBatch['articles'] = await response.json();
      if (signal.aborted) return;
      setPublishedArticles(articles);
      setPublishedError(false);
    } catch {
      if (!signal.aborted) setPublishedError(true);
    } finally {
      if (!signal.aborted) setPublishedLoading(false);
    }
  }, [isEditor]);

  useEffect(() => {
    let mounted = true;
    let refreshOnReturn = false;
    // Let a discarded Strict Mode effect clean up before opening a request.
    queueMicrotask(() => {
      if (!mounted) return;
      void loadBrowse('initial');
      void loadPublished();
    });
    const onPageShow = (event: PageTransitionEvent) => {
      if (event.persisted) {
        refreshOnReturn = false;
        browseRequest.current?.abort();
        browseRequest.current = null;
        pendingRefresh.current = false;
        void loadBrowse('initial');
        void loadPublished();
      }
    };
    const refreshArticles = () => {
      refreshInBackground();
      void loadPublished();
    };
    const onStorage = (event: StorageEvent) => {
      if (event.key !== studioDashboardChangeKey(viewer) || !event.newValue) return;
      if (document.visibilityState !== 'visible') {
        refreshOnReturn = true;
        return;
      }
      refreshArticles();
    };
    const onVisibilityChange = () => {
      if (document.visibilityState !== 'visible') return;
      if (refreshOnReturn) {
        refreshOnReturn = false;
        refreshInBackground();
      }
      void loadPublished();
    };
    window.addEventListener(contentEvent, refreshArticles);
    window.addEventListener('pageshow', onPageShow);
    window.addEventListener('storage', onStorage);
    document.addEventListener('visibilitychange', onVisibilityChange);
    return () => {
      mounted = false;
      window.removeEventListener(contentEvent, refreshArticles);
      window.removeEventListener('pageshow', onPageShow);
      window.removeEventListener('storage', onStorage);
      document.removeEventListener('visibilitychange', onVisibilityChange);
      publishedRequest.current?.abort();
      browseRequest.current?.abort();
      browseRequest.current = null;
      pendingRefresh.current = false;
      searchRequest.current?.abort();
      searchRequest.current = null;
    };
  }, [loadPublished, loadBrowse, refreshInBackground, viewer]);

  const nextBrowseCursor = cache?.browse.nextCursor;
  useEffect(() => {
    if (!assignmentOnly || !nextBrowseCursor || browseStatus !== 'idle' || error) return;
    const timer = setTimeout(() => void loadBrowse('more'), 0);
    return () => clearTimeout(timer);
  }, [assignmentOnly, nextBrowseCursor, browseStatus, error, loadBrowse]);

  const normalizedQuery = normalizeEditorialSearch(query);
  const search = cache?.browse.nextCursor ? dashboardSearchKey(normalizedQuery, status) : '';
  const revision = cache?.revision;
  const loadSearch = useCallback(async (search: string, query: string, status?: string) => {
    const before = current.current;
    const previous = before && Object.hasOwn(before.searches, search) ? before.searches[search] : undefined;
    if (!before?.browse.nextCursor || before.revision === rejectedSearchRevision.current || previous?.nextCursor === null || searchRequest.current) return;
    const controller = new AbortController();
    const { signal } = controller;
    searchRequest.current = controller;
    setSearchState({ query: search, loading: true, error: false });
    try {
      const headers = revisionHeaders(before.revision);
      const skip = Object.entries({ ...before.browse.pages, ...before.searchPages }).flatMap(([offset, page]) =>
        page.shard ? [String(Number(offset) / EDITORIAL_BATCH_SIZE)] : []).join(',');
      if (skip) headers['X-Studio-Skip'] = skip.length <= 4096 ? skip : skip.slice(0, 4097).split(',').slice(0, -1).join(',');
      const response = await fetch(batchUrl(previous?.nextCursor ?? null, query, false, status), {
        signal, ...(Object.keys(headers).length ? { headers } : {}),
      });
      if (signal.aborted || current.current?.revision !== before.revision) return;
      if (response.status === 409) {
        rejectedSearchRevision.current = before.revision;
        setSearchRecovery('refreshing');
        refreshInBackground();
        return;
      }
      if (response.status === 401 || response.status === 403) {
        clearDashboardCache();
        browseRequest.current?.abort();
        browseRequest.current = null;
        pendingRefresh.current = false;
        void loadBrowse('initial');
        return;
      }
      if (!response.ok) throw new Error('Unable to search articles.');
      const batch: EditorialBatch = await response.json();
      const page = await draftPage(batch);
      const active = current.current;
      if (signal.aborted || !active || active.revision !== before.revision) return;
      if (before.revision && response.headers.get('X-Studio-Revision') !== before.revision) throw new Error('Search revision changed.');
      const indexed = indexedPage(response);
      const progress = {
        pages: indexed || !page.articles.length ? previous?.pages ?? {} : { ...previous?.pages, [previous?.nextCursor?.offset ?? 0]: page },
        nextCursor: batch.nextCursor,
      };
      commit({
        ...active, searches: rememberSearch(active, search, progress),
        searchPages: indexed ? { ...active.searchPages, [indexed.offset]: { ...page, shard: indexed.shard } } : active.searchPages,
      });
      setSearchState({ query: search, loading: false, error: false });
    } catch {
      if (!signal.aborted) setSearchState({ query: search, loading: false, error: true });
    } finally {
      if (searchRequest.current === controller) searchRequest.current = null;
    }
  }, [commit, loadBrowse, refreshInBackground]);

  useEffect(() => {
    if (!search) return;
    const timer = setTimeout(() => void loadSearch(search, normalizedQuery, status), normalizedQuery ? 180 : 0);
    return () => {
      clearTimeout(timer);
      searchRequest.current?.abort();
      searchRequest.current = null;
    };
  }, [loadSearch, search, normalizedQuery, status, revision]);

  const browse = cache?.browse;
  const matched = search && cache && Object.hasOwn(cache.searches, search) ? cache.searches[search] : undefined;
  const searchPages = search ? cache?.searchPages : undefined;
  const articles = useMemo(() => {
    const pages = [...Object.values(browse?.pages ?? {}), ...Object.values(searchPages ?? {}), ...Object.values(matched?.pages ?? {})];
    const { articles, collections } = pages.length ? flattenPages(pages) : emptyPage;
    return applyEditorialCollections(articles, collections);
  }, [browse, matched, searchPages]);
  const hasMore = browse?.nextCursor !== null;
  const queryState = searchState?.query === search ? searchState : undefined;
  return <DashboardClient {...props} articles={articles} publishedArticles={publishedArticles}
    publishedLoading={publishedLoading} onSearch={setFilters} foldersComplete={!hasMore && !loading && !error}
    retryPublished={publishedError ? () => {
      setPublishedError(false);
      setPublishedLoading(true);
      void loadPublished();
    } : undefined}
    pagination={search ? {
      hasMore: matched?.nextCursor !== null,
      loading: searchRecovery ? searchRecovery === 'refreshing' : queryState?.loading ?? !matched,
      error: searchRecovery ? searchRecovery === 'failed' : queryState?.error ?? false,
      paused: Boolean(searchRecovery),
      loadMore: () => {
        if (!searchRecovery) return void loadSearch(search, normalizedQuery, status);
        setSearchRecovery('refreshing');
        refreshInBackground();
      },
    } : {
      hasMore, loading, error,
      loadMore: () => {
        if (failedBrowse) void loadBrowse(failedBrowse);
        else if (browse?.nextCursor) void loadBrowse('more');
      },
    }} />;
}
