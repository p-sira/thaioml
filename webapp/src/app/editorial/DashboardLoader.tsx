'use client';

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { listEditorialArticles } from '@/app/actions/github';
import { applyEditorialCollections, EDITORIAL_BATCH_SIZE, type EditorialBatch } from '@/lib/editorial';
import DashboardClient, { type DashboardClientProps } from './DashboardClient';

export default function DashboardLoader(props: Omit<DashboardClientProps, 'articles' | 'pagination'>) {
  const [loaded, setLoaded] = useState<EditorialBatch>({ articles: [], collections: [], nextCursor: null });
  const [hasMore, setHasMore] = useState(true);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState(false);
  const inFlight = useRef(false);
  const started = useRef(false);
  const batchSize = useRef(EDITORIAL_BATCH_SIZE);

  const loadMore = useCallback(async () => {
    if (inFlight.current || !hasMore || error) return;
    inFlight.current = true;
    setLoading(true);
    try {
      let batch: EditorialBatch;
      for (;;) {
        try {
          batch = await listEditorialArticles(loaded.nextCursor, batchSize.current);
          break;
        } catch (error) {
          // Retry the same read with less work if a Worker request fails.
          if (batchSize.current <= 5) throw error;
          batchSize.current = Math.max(5, Math.floor(batchSize.current / 2));
        }
      }
      setLoaded(previous => ({
        articles: [...previous.articles, ...batch.articles],
        collections: [...previous.collections, ...batch.collections],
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

  const articles = useMemo(() => applyEditorialCollections(loaded.articles, loaded.collections), [loaded]);
  return <DashboardClient {...props} articles={articles} pagination={{ hasMore, loading, error, loadMore }} />;
}
