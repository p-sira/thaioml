'use client';

import { useRef, useState } from 'react';
import { listArticleRevisions } from '@/app/actions/github';
import type { ArticleRevision } from '@/lib/article-comparison';

type History = { revisions: ArticleRevision[]; nextPage: number | null; loading: boolean; error?: string };
const emptyHistory = (): History => ({ revisions: [], nextPage: 1, loading: false });

export function revisionValue(revision: ArticleRevision) {
  return `version:${revision.version}`;
}

export function useArticleRevisionHistory(filePath: string) {
  const [history, setHistory] = useState(emptyHistory);
  const [open, setOpen] = useState(false);
  const generation = useRef(0);

  async function load(page: number) {
    const request = generation.current;
    setHistory(previous => ({ ...previous, loading: true, error: undefined }));
    try {
      const result = await listArticleRevisions(filePath, page);
      if (!result.success) throw new Error(result.error);
      if (request !== generation.current) return;
      setHistory(previous => {
        const seen = new Set(previous.revisions.map(revisionValue));
        return { revisions: [...previous.revisions, ...result.history.revisions.filter(revision => !seen.has(revisionValue(revision)))], nextPage: result.history.hasMore ? page + 1 : null, loading: false };
      });
    } catch (error) {
      if (request !== generation.current) return;
      setHistory(previous => ({ ...previous, loading: false, error: error instanceof Error ? error.message : 'Unable to load published versions.' }));
    }
  }

  function show() {
    setOpen(true);
    void load(1);
  }

  function reset() {
    generation.current++;
    setOpen(false);
    setHistory(emptyHistory());
  }

  return { history, open, show, reset, load, revisions: history.revisions };
}

export function RevisionOptions({ revisions }: { revisions: ArticleRevision[] }) {
  return revisions.length > 0 && <optgroup label="Published versions">
    {revisions.map(revision => <option key={revisionValue(revision)} value={revisionValue(revision)}>
      Version {revision.version} · {revision.date.slice(0, 10)}
    </option>)}
  </optgroup>;
}

export function RevisionHistoryControls({ history, open, show, load }: ReturnType<typeof useArticleRevisionHistory>) {
  if (!open) return <button type="button" onClick={show} className="rounded-md border border-border bg-background px-2 py-1 text-foreground">Published versions</button>;
  return <>
    {history.error && <span role="alert">{history.error}</span>}
    {history.loading ? <span role="status">Loading published versions…</span>
      : history.nextPage !== null ? <button type="button" onClick={() => void load(history.nextPage!)} className="rounded-md border border-border bg-background px-2 py-1 text-foreground">{history.error ? 'Retry published versions' : 'Load older versions'}</button>
        : history.revisions.length === 0 ? <span>No published versions</span> : null}
  </>;
}
