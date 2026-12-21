'use client';

import { useEffect, useState } from 'react';
import { normalizeEditorialSearch } from '@/lib/editorial-search';
import { contentEvent } from '@/lib/studio-version';
import { studioDashboardChangeKey } from '@/lib/studio-dashboard-events';
import { studioNewArticleHref } from '@/lib/studio-article-route';
import type { TerminologyConcept } from '@/lib/terminology';

type MissingArticle = Pick<TerminologyConcept, 'id' | 'label'> & { referenceCount: number };

export function useMissingArticles(active: boolean, viewer: string) {
  const [articles, setArticles] = useState<MissingArticle[]>();
  const [error, setError] = useState(false);
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    if (!active) return;
    let request: AbortController | undefined;
    async function load() {
      request?.abort();
      request = new AbortController();
      const { signal } = request;
      try {
        const response = await fetch('/api/studio/missing-articles', { signal });
        if (!response.ok) throw new Error('Unable to load missing articles.');
        const articles: MissingArticle[] = await response.json();
        if (!signal.aborted) {
          setArticles(articles);
          setError(false);
        }
      } catch {
        if (!signal.aborted) setError(true);
      }
    }
    function onVisibilityChange() {
      if (document.visibilityState === 'visible') void load();
    }
    function onStorage(event: StorageEvent) {
      if (document.visibilityState === 'visible' && event.key === studioDashboardChangeKey(viewer)) void load();
    }
    function onPageShow(event: PageTransitionEvent) {
      if (event.persisted) void load();
    }
    const timer = window.setTimeout(() => void load(), 0);
    document.addEventListener('visibilitychange', onVisibilityChange);
    window.addEventListener(contentEvent, load);
    window.addEventListener('storage', onStorage);
    window.addEventListener('pageshow', onPageShow);
    return () => {
      window.clearTimeout(timer);
      request?.abort();
      document.removeEventListener('visibilitychange', onVisibilityChange);
      window.removeEventListener(contentEvent, load);
      window.removeEventListener('storage', onStorage);
      window.removeEventListener('pageshow', onPageShow);
    };
  }, [active, viewer, attempt]);

  return { articles, error, retry: () => { setError(false); setAttempt(value => value + 1); } };
}

export default function MissingArticles({ articles, error, retry, query, visibleCount, revealMore, canPitch }: {
  articles?: MissingArticle[];
  error: boolean;
  retry: () => void;
  query: string;
  visibleCount: number;
  revealMore: () => void;
  canPitch: boolean;
}) {
  if (error) return <p role="status" className="text-sm">
    Unable to load missing articles. <button type="button" className="text-accent underline" onClick={retry}>Try again</button>
  </p>;
  if (!articles) return <p role="status" className="text-sm text-foreground-muted">Loading missing articles…</p>;
  const matches = articles.filter(({ id, label }) => id.includes(query) || normalizeEditorialSearch(label).includes(query));
  const visible = matches.slice(0, visibleCount);
  return (
    <section aria-label="Missing articles" className="space-y-4">
      <p className="text-sm text-foreground-muted">Library topics without a published article or editorial draft.</p>
      {!canPitch && <p className="text-sm">
        To propose an article, <a href="mailto:info@thaioml.org" className="text-accent underline">request author access</a>.
      </p>}
      <p role="status" className="text-sm text-foreground-muted">{matches.length ? `Showing ${visible.length} of ${matches.length} topics` :
        query ? 'No missing articles match your search.' : 'No missing articles found.'}</p>
      <ul className="divide-y divide-border rounded-lg border border-border empty:hidden">
        {visible.map(concept => <li key={concept.id} className="flex flex-wrap items-center justify-between gap-2 px-4 py-3">
          <div className="min-w-0">
            <a href={`/stub/${concept.id}`} target="_blank" rel="noopener" className="font-medium text-accent hover:underline wrap-anywhere">
              {concept.label}
            </a>
            <p className="text-xs text-foreground-muted">
              SNOMED CT {concept.id} · {concept.referenceCount} {concept.referenceCount === 1 ? 'library reference' : 'library references'}
            </p>
          </div>
          {canPitch && <a href={studioNewArticleHref(concept)} target="_blank" rel="noopener"
            aria-label={`Propose an article for ${concept.label}`} className="text-sm font-medium text-accent hover:underline">
            Propose article
          </a>}
        </li>)}
      </ul>
      {visible.length < matches.length && <button type="button" className="rounded-md border border-border px-3 py-2 text-sm" onClick={revealMore}>Load more</button>}
    </section>
  );
}
