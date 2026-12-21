'use client';

import Link from 'next/link';
import { useEffect, useState } from 'react';
import { TRENDING_ARTICLE_LIMIT, type TrendingArticle } from '@/lib/trending-articles';

export function TrendingArticles({ suggestedArticles }: { suggestedArticles: TrendingArticle[] }) {
  const [trending, setTrending] = useState<TrendingArticle[]>([]);

  useEffect(() => {
    const controller = new AbortController();
    fetch('/api/trending', { signal: controller.signal })
      .then(response => response.ok ? response.json() : [])
      .then(articles => { if (!controller.signal.aborted && Array.isArray(articles)) setTrending(articles); })
      .catch(() => {});
    return () => controller.abort();
  }, []);

  const articles = [...trending, ...suggestedArticles.filter(article =>
    !trending.some(item => item.url === article.url),
  )].slice(0, TRENDING_ARTICLE_LIMIT);

  if (!articles.length) return null;

  const label = trending.length === 0 ? 'Suggested articles'
    : trending.length < articles.length ? 'Trending and suggested articles'
    : 'Trending';

  return (
    <div className="mt-8 flex flex-wrap items-center justify-center gap-2">
      <span className="text-sm font-medium text-foreground/50">{label}:</span>
      {articles.map(article => (
        <Link key={article.url} href={article.url} className="px-3 py-1 rounded-full bg-foreground/5 text-foreground/70 text-sm hover:bg-foreground/10 transition">
          {article.title}
        </Link>
      ))}
    </div>
  );
}
