import type { Metadata } from 'next';
import Link from 'next/link';
import type { SortedResult } from 'fumadocs-core/search';
import { LibrarySearchBox } from '@/components/LibrarySearchBox';
import { librarySearch } from '@/lib/librarySearch';

export const metadata: Metadata = { title: 'Search | ThaiOML' };

// Fumadocs returns highlighted Markdown. Render its mark delimiters as React
// elements rather than interpreting arbitrary HTML from indexed content.
function HighlightedMatch({ content }: { content: string }) {
  return content.split(/(<mark>[\s\S]*?<\/mark>)/g).map((part, index) =>
    part.startsWith('<mark>') && part.endsWith('</mark>')
      ? <mark key={index} className="bg-foreground/10 text-foreground font-semibold rounded-sm">{part.slice(6, -7)}</mark>
      : part,
  );
}

function groupResults(results: SortedResult[]) {
  const groups: { page: SortedResult; matches: SortedResult[] }[] = [];
  for (const result of results) {
    if (result.type === 'page') {
      groups.push({ page: result, matches: [] });
    } else {
      const group = groups.at(-1);
      if (group && group.matches.length < 3) group.matches.push(result);
    }
  }
  return groups;
}

export default async function SearchPage({ searchParams }: {
  searchParams: Promise<{ q?: string | string[] }>;
}) {
  const { q } = await searchParams;
  const query = ((Array.isArray(q) ? q[0] : q) ?? '').trim().slice(0, 200);
  let groups: ReturnType<typeof groupResults> = [];
  let failed = false;

  if (query) {
    try {
      groups = groupResults(await librarySearch.search(query));
    } catch (error) {
      console.error('Library search failed:', error instanceof Error ? error.name : 'Unknown error');
      failed = true;
    }
  }

  return (
    <section className="flex-1 w-full max-w-3xl mx-auto px-6 py-12">
      <h1 className="text-3xl font-bold text-foreground mb-6">Search</h1>
      <LibrarySearchBox query={query} />

      <div className="mt-8" aria-label="Search results">
        {!query ? (
          <p className="text-foreground-muted">Search articles and other library content.</p>
        ) : failed ? (
          <p role="alert" className="text-foreground-muted">Search is temporarily unavailable. Please try again.</p>
        ) : groups.length === 0 ? (
          <p className="text-foreground-muted">No results found for &ldquo;{query}&rdquo;. Try a different search term.</p>
        ) : (
          <>
            <h2 className="text-sm font-medium text-foreground-muted mb-3">Results for &ldquo;{query}&rdquo;</h2>
            <ul className="divide-y divide-border">
              {groups.map(({ page, matches }) => (
                <li key={page.id} className="py-5 first:pt-2">
                  <h3 className="text-lg font-semibold">
                    <Link href={page.url} className="text-foreground hover:underline underline-offset-4">
                      <HighlightedMatch content={page.content} />
                    </Link>
                  </h3>
                  {matches.length > 0 && (
                    <ul className="mt-2 space-y-2">
                      {matches.map(match => (
                        <li key={match.id}>
                          <Link href={match.url} className="block text-sm leading-relaxed text-foreground-muted line-clamp-3 hover:text-foreground">
                            <HighlightedMatch content={match.content} />
                          </Link>
                        </li>
                      ))}
                    </ul>
                  )}
                </li>
              ))}
            </ul>
          </>
        )}
      </div>
    </section>
  );
}
