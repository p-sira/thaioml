'use client';

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { applyEditorialCollections, type EditorialBatch, type EditorialCollectionMembership } from '@/lib/editorial';
import DashboardClient, { type DashboardClientProps } from './DashboardClient';

export default function DashboardLoader(props: Omit<DashboardClientProps, 'articles' | 'pagination' | 'publishedArticles' | 'publishedLoading' | 'publishedError'>) {
  const [loaded, setLoaded] = useState<Omit<EditorialBatch, 'hubs'> & { collections: EditorialCollectionMembership[] }>({ articles: [], collections: [], nextCursor: null });
  const [publishedArticles, setPublishedArticles] = useState<EditorialBatch['articles']>([]);
  const [publishedLoading, setPublishedLoading] = useState(props.isEditor);
  const [publishedError, setPublishedError] = useState(false);
  const [hasMore, setHasMore] = useState(true);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState(false);
  const inFlight = useRef(false);
  const started = useRef(false);

  const loadMore = useCallback(async () => {
    if (inFlight.current || !hasMore || error) return;
    inFlight.current = true;
    setLoading(true);
    try {
      const cursor = loaded.nextCursor;
      const query = cursor ? `?${new URLSearchParams({ tree: cursor.tree, offset: String(cursor.offset) })}` : '';
      const response = await fetch(`/api/studio/articles${query}`);
      if (!response.ok) throw new Error('Unable to load articles.');
      const batch: EditorialBatch = await response.json();
      const collections = batch.collections ?? [];
      if (batch.hubs.length) {
        const { editorialCollectionMembership } = await import('@/lib/editorial-collections');
        const articlesByPath = new Map(batch.articles.map(article => [article.path, article]));
        for (const hub of batch.hubs) {
          const article = articlesByPath.get(hub.path);
          const membership = article && editorialCollectionMembership(article, hub.body);
          if (membership) collections.push(membership);
        }
      }
      setLoaded(previous => ({
        articles: [...previous.articles, ...batch.articles],
        collections: [...previous.collections, ...collections],
        nextCursor: batch.nextCursor,
      }));
      setHasMore(batch.nextCursor !== null);
    } catch {
      setError(true);
    } finally {
      inFlight.current = false;
      setLoading(false);
    }
  }, [loaded.nextCursor, hasMore, error]);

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

  const articles = useMemo(() => applyEditorialCollections(loaded.articles, loaded.collections), [loaded]);
  return <DashboardClient {...props} articles={articles} publishedArticles={publishedArticles}
    publishedLoading={publishedLoading} publishedError={publishedError}
    pagination={{ hasMore, loading, error, loadMore }} />;
}
