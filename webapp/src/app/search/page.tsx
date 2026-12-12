import type { Metadata } from 'next';
import { Suspense } from 'react';
import LibrarySearch from './LibrarySearch';
import { getPublishedArticleCount } from '@/lib/source';

export const dynamic = 'force-static';
export const metadata: Metadata = { title: 'Search | ThaiOML' };

export default function SearchPage() {
  return (
    <section className="flex-1 w-full max-w-3xl mx-auto px-6 py-12">
      <h1 className="text-3xl font-bold text-foreground mb-6">Search</h1>
      <Suspense fallback={<p className="text-foreground-muted">Loading search&hellip;</p>}>
        <LibrarySearch articleCount={getPublishedArticleCount()} />
      </Suspense>
      <noscript><p>Library search requires JavaScript.</p></noscript>
    </section>
  );
}
