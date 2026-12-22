'use client';

import Link from 'next/link';
import { useEffect, useState } from 'react';
import { TRENDING_ARTICLE_LIMIT, type TrendingArticle } from '@/lib/trending-articles';

const extraLinkVisibility = ['hidden @min-[36rem]:block', 'hidden @min-[48rem]:block'];

export function TrendingArticles({ suggestedArticles }: { suggestedArticles: TrendingArticle[] }) {
  const [trending, setTrending] = useState<TrendingArticle[] | null>(null);

  useEffect(() => {
    const controller = new AbortController();
    fetch('/api/trending', { signal: controller.signal })
      .then(response => response.ok ? response.json() : [])
      .catch(() => [])
      .then(articles => {
        if (!controller.signal.aborted) setTrending(Array.isArray(articles) ? articles : []);
      });
    return () => controller.abort();
  }, []);

  if (trending === null) return <div aria-hidden="true" className="mt-8 min-h-7" />;

  const articles = [...trending, ...suggestedArticles.filter(article =>
    !trending.some(item => item.url === article.url),
  )].slice(0, TRENDING_ARTICLE_LIMIT);

  if (!articles.length) return null;

  const label = trending.length ? 'Trending' : 'Suggested';

  return (
    <div className="@container mt-8 w-full">
      <div className="flex min-h-7 items-center justify-center gap-2">
        <span className="shrink-0 text-sm font-medium text-foreground/50">{label}:</span>
        {articles.map((article, index) => (
          <Link
            prefetch={false}
            key={article.url}
            href={article.url}
            title={article.title}
            className={`min-w-0 truncate rounded-full bg-foreground/5 px-2 py-1 text-sm text-foreground/70 transition hover:bg-foreground/10 sm:px-3 ${extraLinkVisibility[index - 3] ?? ''}`}
          >
            {article.title}
            {trending.length > 0 && index >= trending.length && <span className="sr-only"> (suggested)</span>}
          </Link>
        ))}
      </div>
    </div>
  );
}
