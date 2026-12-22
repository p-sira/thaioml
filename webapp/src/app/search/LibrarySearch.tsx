'use client';

import { useEffect, useState, useSyncExternalStore, type FormEvent } from 'react';
import Link from 'next/link';
import { useSearchParams } from 'next/navigation';
import type { SortedResult } from 'fumadocs-core/search';
import { searchLibrary } from '@/lib/library-search-client';
import { LibrarySearchBox } from '@/components/LibrarySearchBox';

function normalizeQuery(query: string) {
  return query.trim().slice(0, 200);
}

// Next updates useSearchParams on navigation. Hydrate the static shell with
// its build-time value before rendering results for the actual URL.
const subscribeToQuery = () => () => {};

// Search returns highlighted Markdown. Render the mark delimiters as React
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

export default function LibrarySearch({ articleCount }: { articleCount: number }) {
  const searchParams = useSearchParams();
  const query = useSyncExternalStore(
    subscribeToQuery,
    () => normalizeQuery(searchParams.get('q') ?? ''),
    () => null,
  );
  const [fullQuery, setFullQuery] = useState('');
  const full = fullQuery === query;
  const [result, setResult] = useState<{
    query: string;
    full: boolean;
    more?: boolean;
    groups: ReturnType<typeof groupResults> | null;
  }>();

  useEffect(() => {
    if (!query) return;
    const controller = new AbortController();
    searchLibrary(query, full, controller.signal)
      .then(({ results, more }) => {
        if (!controller.signal.aborted) setResult({ query, full, more, groups: groupResults(results) });
      })
      .catch(() => {
        if (!controller.signal.aborted) setResult({ query, full, groups: null });
      });
    return () => controller.abort();
  }, [query, full]);

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const nextQuery = normalizeQuery(String(new FormData(event.currentTarget).get('q') ?? ''));
    if (nextQuery === query) return;
    const url = nextQuery ? `?${new URLSearchParams({ q: nextQuery })}` : window.location.pathname;
    setFullQuery('');
    window.history.pushState(null, '', url);
  }

  const groups = result?.query === query && result.full === full ? result.groups : undefined;

  return (
    <>
      <LibrarySearchBox key={query ?? ''} articleCount={articleCount} query={query ?? ''} onSubmit={submit} />

      <div className="mt-8 wrap-anywhere" aria-label="Search results" aria-live="polite">
        {query === null ? null : !query ? (
          <p className="text-foreground-muted">Search articles and other library content.</p>
        ) : groups === undefined ? (
          <p className="text-foreground-muted">Searching&hellip;</p>
        ) : groups === null ? (
          <p className="text-foreground-muted">Search is temporarily unavailable. Reload the page to try again.</p>
        ) : groups.length === 0 ? (
          <p className="text-foreground-muted">No results found for &ldquo;{query}&rdquo;. Try a different search term.</p>
        ) : (
          <>
            <h2 className="text-sm font-medium text-foreground-muted mb-3">Results for &ldquo;{query}&rdquo;</h2>
            <ul className="divide-y divide-border">
              {groups.map(({ page, matches }) => (
                <li key={page.id} className="py-5 first:pt-2">
                  <h3 className="text-lg font-semibold">
                    <Link href={page.url} prefetch={false} className="text-foreground hover:underline underline-offset-4">
                      <HighlightedMatch content={page.content} />
                    </Link>
                  </h3>
                  {matches.length > 0 && (
                    <ul className="mt-2 space-y-2">
                      {matches.map(match => (
                        <li key={match.id}>
                          <Link href={match.url} prefetch={false} className="block text-sm leading-relaxed text-foreground-muted line-clamp-3 hover:text-foreground">
                            <HighlightedMatch content={match.content} />
                          </Link>
                        </li>
                      ))}
                    </ul>
                  )}
                </li>
              ))}
            </ul>
            {result?.more && (
              <button type="button" className="mt-4 underline underline-offset-4" onClick={() => setFullQuery(query)}>
                Search full text for &ldquo;{query}&rdquo;
              </button>
            )}
          </>
        )}
      </div>
    </>
  );
}
