'use client';

import Link from 'next/link';
import { useEffect, useState } from 'react';

export function TrendingArticles() {
  const [articles, setArticles] = useState<{ url: string; title: string }[]>([]);

  useEffect(() => {
    const controller = new AbortController();
    fetch('/api/trending', { signal: controller.signal })
      .then(response => response.ok ? response.json() : [])
      .then(articles => { if (!controller.signal.aborted) setArticles(articles); })
      .catch(() => {});
    return () => controller.abort();
  }, []);

  if (!articles.length) return null;

  return (
    <div className="mt-8 flex flex-wrap items-center justify-center gap-2">
      <span className="text-sm font-medium text-foreground/50">Trending:</span>
      {articles.map(article => (
        <Link key={article.url} href={article.url} className="px-3 py-1 rounded-full bg-foreground/5 text-foreground/70 text-sm hover:bg-foreground/10 transition">
          {article.title}
        </Link>
      ))}
    </div>
  );
}
