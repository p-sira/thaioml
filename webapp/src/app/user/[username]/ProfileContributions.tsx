'use client';

import Link from 'next/link';
import { useEffect, useState } from 'react';
import { Archive, ChevronLeft, ChevronRight } from 'lucide-react';
import { ARTICLE_PAGE_SIZE, paginationPageNumbers } from '@/lib/article-pagination';
import { CONTRIBUTION_ASSET_DIRECTORY, contributionFilename, type Contribution } from '@/lib/contributions';
import { buttonStyles } from '@/components/ui/Button';

export default function ProfileContributions({ username, total }: { username: string; total: number }) {
  const [page, setPage] = useState(1);
  const [attempt, setAttempt] = useState(0);
  const [result, setResult] = useState<{ page: number; attempt: number; articles: Contribution[] | null }>();
  const pageCount = Math.ceil(total / ARTICLE_PAGE_SIZE);
  const currentPage = Math.min(page, Math.max(1, pageCount));
  const current = result?.page === currentPage && result.attempt === attempt ? result : undefined;
  const expectedCount = Math.min(ARTICLE_PAGE_SIZE, total - (currentPage - 1) * ARTICLE_PAGE_SIZE);

  useEffect(() => {
    if (!total) return;
    const controller = new AbortController();
    async function loadPage() {
      try {
        const response = await fetch(`/${CONTRIBUTION_ASSET_DIRECTORY}/${contributionFilename(username, currentPage)}`, { signal: controller.signal });
        if (!response.ok) throw new Error('Unable to load contributions.');
        const articles: Contribution[] = await response.json();
        if (!Array.isArray(articles) || articles.length !== expectedCount) throw new Error('Contribution page changed.');
        if (!controller.signal.aborted) setResult({ page: currentPage, attempt, articles });
      } catch {
        if (!controller.signal.aborted) setResult({ page: currentPage, attempt, articles: null });
      }
    }
    void loadPage();
    return () => controller.abort();
  }, [username, total, currentPage, attempt, expectedCount]);

  const pageButton = buttonStyles({ variant: 'ghost', size: 'sm', className: 'min-w-8 justify-center tabular-nums' });

  return (
    <section aria-labelledby="contributions-heading" className="min-w-0 rounded-xl border border-border bg-background">
      <div className="flex items-center justify-between gap-3 px-5 sm:px-6 py-4 border-b border-border">
        <h2 id="contributions-heading" className="flex items-center gap-2 text-lg font-semibold text-foreground-strong">
          <Archive size={20} className="shrink-0 text-foreground-muted" aria-hidden="true" />
          Article contributions
        </h2>
        <span aria-label={`${total} contributions`} className="shrink-0 rounded-full bg-surface px-2.5 py-0.5 text-sm font-medium tabular-nums text-foreground-muted">{total.toLocaleString('en-US')}</span>
      </div>

      {!total ? (
        <p className="px-5 sm:px-6 py-10 text-center text-sm text-foreground-muted">No published article contributions yet.</p>
      ) : (
        <>
          <div aria-busy={!current}>
            {!current ? (
              <p role="status" className="px-5 sm:px-6 py-10 text-center text-sm text-foreground-muted">Loading contributions…</p>
            ) : !current.articles ? (
              <div className="px-5 sm:px-6 py-8 text-center text-sm">
                <p role="alert" className="text-foreground-muted mb-3">Could not load contributions.</p>
                <button type="button" onClick={() => setAttempt(value => value + 1)} className={buttonStyles({ variant: 'secondary', size: 'sm' })}>Retry</button>
              </div>
            ) : (
              <ul className="divide-y divide-border">
                {current.articles.map(article => (
                  <li key={article.url}>
                    <Link href={article.url} prefetch={false} className="group block px-5 sm:px-6 py-4 transition-colors hover:bg-surface focus-visible:outline-2 focus-visible:outline-accent focus-visible:-outline-offset-2">
                      <h3 className="font-semibold text-foreground-strong group-hover:text-accent wrap-break-word">{article.title}</h3>
                      <div className="mt-2 flex flex-wrap items-center gap-x-2 gap-y-1.5 text-xs">
                        {article.roles.map(role => <span key={role} className="rounded-md bg-surface border border-border px-2 py-0.5 font-medium text-foreground">{role}</span>)}
                        {article.type && <span className="text-foreground-muted capitalize">{article.type}</span>}
                      </div>
                    </Link>
                  </li>
                ))}
              </ul>
            )}
          </div>
          {pageCount > 1 && (
            <div className="border-t border-border px-3 sm:px-5 py-4 flex flex-wrap items-center justify-between gap-3">
              <p aria-live="polite" className="text-xs text-foreground-muted tabular-nums">
                {(currentPage - 1) * ARTICLE_PAGE_SIZE + 1}–{Math.min(currentPage * ARTICLE_PAGE_SIZE, total)} of {total.toLocaleString('en-US')}
              </p>
              <nav aria-label="Contribution pages" className="flex flex-wrap items-center gap-1">
                <button type="button" aria-label="Previous page" disabled={currentPage === 1} onClick={() => setPage(currentPage - 1)} className={pageButton}><ChevronLeft size={16} /></button>
                {paginationPageNumbers(currentPage, pageCount).map(number => typeof number === 'number' ? (
                  <button type="button" key={number} aria-label={`Page ${number}`} aria-current={number === currentPage ? 'page' : undefined} onClick={() => setPage(number)} className={number === currentPage ? buttonStyles({ variant: 'secondary', size: 'sm', className: 'min-w-8 justify-center tabular-nums border border-border font-semibold' }) : pageButton}>{number}</button>
                ) : <span key={number} className="px-1 text-foreground-muted" aria-hidden="true">…</span>)}
                <button type="button" aria-label="Next page" disabled={currentPage === pageCount} onClick={() => setPage(currentPage + 1)} className={pageButton}><ChevronRight size={16} /></button>
              </nav>
            </div>
          )}
        </>
      )}
    </section>
  );
}
