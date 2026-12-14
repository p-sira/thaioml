'use client';

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { applyEditorialCollections, type EditorialBatch, type EditorialCollectionMembership } from '@/lib/editorial';
import { isScopedEditor } from '@/lib/editorial-access';
import { normalizeEditorialSearch } from '@/lib/editorial-search';
import DashboardClient, { type DashboardClientProps } from './DashboardClient';

async function readBatch(response: Response): Promise<EditorialBatch> {
  if (!response.ok) throw new Error('Unable to load articles.');
  const result: EditorialBatch | EditorialBatch[] = await response.json();
  if (Array.isArray(result)) {
    return {
      articles: [...new Map(result.flatMap(batch => batch.articles.map(article => [article.path, article] as const))).values()],
      collections: result.flatMap(batch => batch.collections ?? []),
      hubs: [],
      nextCursor: null,
    };
  }
  return result;
}

async function batchCollections(batch: EditorialBatch) {
  const collections = [...batch.collections ?? []];
  if (batch.hubs.length) {
    const { editorialCollectionMembership } = await import('@/lib/editorial-collections');
    const articlesByPath = new Map(batch.articles.map(article => [article.path, article]));
    for (const hub of batch.hubs) {
      const article = articlesByPath.get(hub.path);
      const membership = article && editorialCollectionMembership(article, hub.body);
      if (membership) collections.push(membership);
    }
  }
  return collections;
}

function useDraftSearch(query: string) {
  const [result, setResult] = useState<{ query: string; batch?: EditorialBatch; loading: boolean; error: boolean }>();
  const request = useRef<{ controller: AbortController; timer: ReturnType<typeof setTimeout>; busy: boolean }>(null);
  const current = result?.query === query ? result : undefined;

  const load = useCallback(async (search: string, previous?: EditorialBatch) => {
    const active = request.current;
    if (!active || active.busy) return;
    clearTimeout(active.timer);
    active.busy = true;
    const { signal } = active.controller;
    const cursor = previous?.nextCursor;
    const params = new URLSearchParams({ q: search });
    if (cursor) {
      params.set('tree', cursor.tree);
      params.set('offset', String(cursor.offset));
    }
    setResult({ query: search, batch: previous, loading: true, error: false });
    try {
      const batch = await readBatch(await fetch(`/api/studio/articles?${params}`, { signal }));
      const collections = await batchCollections(batch);
      if (!signal.aborted) setResult({
        query: search, loading: false, error: false,
        batch: {
          articles: [...previous?.articles ?? [], ...batch.articles],
          collections: [...previous?.collections ?? [], ...collections],
          hubs: [], nextCursor: batch.nextCursor,
        },
      });
    } catch {
      if (!signal.aborted) setResult({ query: search, batch: previous, loading: false, error: true });
    } finally {
      active.busy = false;
    }
  }, []);

  useEffect(() => {
    if (!query) return;
    const controller = new AbortController();
    const timer = setTimeout(() => void load(query), 180);
    request.current = { controller, timer, busy: false };
    return () => {
      clearTimeout(timer);
      controller.abort();
      request.current = null;
    };
  }, [load, query]);

  return {
    batch: current?.batch,
    hasMore: current?.batch?.nextCursor !== null,
    loading: current?.loading ?? Boolean(query),
    error: current?.error ?? false,
    loadMore: () => void load(query, current?.batch),
  };
}

export default function DashboardLoader(props: Omit<DashboardClientProps, 'articles' | 'pagination' | 'publishedArticles' | 'publishedLoading' | 'publishedError'>) {
  const [loaded, setLoaded] = useState<Omit<EditorialBatch, 'hubs'> & { collections: EditorialCollectionMembership[] }>({ articles: [], collections: [], nextCursor: null });
  const [publishedArticles, setPublishedArticles] = useState<EditorialBatch['articles']>([]);
  const [publishedLoading, setPublishedLoading] = useState(props.isEditor);
  const [publishedError, setPublishedError] = useState(false);
  const [hasMore, setHasMore] = useState(true);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState(false);
  const [query, setQuery] = useState('');
  const search = hasMore && loaded.nextCursor ? normalizeEditorialSearch(query) : '';
  const searchResults = useDraftSearch(search);
  const scoped = Boolean(props.actor && isScopedEditor(props.actor.roles));
  const inFlight = useRef<AbortController | null>(null);
  const started = useRef(false);

  const loadMore = useCallback(async () => {
    if (inFlight.current || !hasMore || error) return;
    const controller = new AbortController();
    const { signal } = controller;
    inFlight.current = controller;
    setLoading(true);
    try {
      const cursor = loaded.nextCursor;
      const query = cursor ? `?${new URLSearchParams({ tree: cursor.tree, offset: String(cursor.offset) })}` : '';
      let batch: EditorialBatch;
      const response = await fetch(`/api/studio/articles${query}`, { signal });
      try {
        batch = await readBatch(response);
      } catch (error) {
        // Only retry an incomplete snapshot stream. An HTTP failure or a
        // departed dashboard must not immediately trigger another Worker call.
        if (signal.aborted || cursor || !scoped || !response.ok) throw error;
        batch = await readBatch(await fetch('/api/studio/articles?paged=1', { signal }));
      }
      if (signal.aborted) return;
      const collections = await batchCollections(batch);
      if (signal.aborted) return;
      setLoaded(previous => ({
        articles: [...previous.articles, ...batch.articles],
        collections: [...previous.collections, ...collections],
        nextCursor: batch.nextCursor,
      }));
      setHasMore(batch.nextCursor !== null);
    } catch {
      if (!signal.aborted) setError(true);
    } finally {
      if (inFlight.current === controller) {
        inFlight.current = null;
        if (!signal.aborted) setLoading(false);
      }
    }
  }, [loaded.nextCursor, hasMore, error, scoped]);

  useEffect(() => () => {
    inFlight.current?.abort();
    inFlight.current = null;
    started.current = false;
  }, []);

  useEffect(() => {
    if (started.current) return;
    started.current = true;
    void loadMore();
  }, [loadMore]);

  useEffect(() => {
    if (!props.isEditor) return;
    const controller = new AbortController();
    fetch('/studio-articles.json', { signal: controller.signal })
      .then(response => {
        if (!response.ok) throw new Error('Unable to load published articles.');
        return response.json() as Promise<EditorialBatch['articles']>;
      })
      .then(articles => {
        if (!controller.signal.aborted) setPublishedArticles(articles);
      })
      .catch(() => {
        if (!controller.signal.aborted) setPublishedError(true);
      })
      .finally(() => {
        if (!controller.signal.aborted) setPublishedLoading(false);
      });
    return () => controller.abort();
  }, [props.isEditor]);

  const matched = searchResults.batch;
  const articles = useMemo(() => {
    if (!matched) return applyEditorialCollections(loaded.articles, loaded.collections);
    const byPath = new Map([...loaded.articles, ...matched.articles].map(article => [article.path, article]));
    const memberships = new Map([...loaded.collections, ...matched.collections ?? []].map(collection => [collection.hubPath, collection]));
    return applyEditorialCollections([...byPath.values()], [...memberships.values()]);
  }, [loaded, matched]);
  return <DashboardClient {...props} articles={articles} publishedArticles={publishedArticles}
    publishedLoading={publishedLoading} publishedError={publishedError} onSearch={setQuery} foldersComplete={!hasMore && !loading && !error}
    pagination={search ? searchResults : { hasMore, loading, error, loadMore }} />;
}
