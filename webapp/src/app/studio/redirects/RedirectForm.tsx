'use client';

import { useEffect, useMemo, useRef, useState, useTransition } from 'react';
import { getSnomedLabels } from '@/app/actions/medical';
import { Button } from '@/components/ui/Button';
import { fieldStyles, FormField } from '@/components/ui/FormField';
import { Modal } from '@/components/ui/Modal';
import { paginationPageNumbers } from '@/lib/article-pagination';
import { libraryRedirectLimit, parseLibraryRedirectRule, redirectDestination, type LibraryRedirects } from '@/lib/library-redirects';
import { saveRedirects } from './actions';

const groups = {
  articles: { title: 'Article URLs', from: 'Old article slug', to: 'Destination article slug', ruleName: 'article redirect' },
  concepts: { title: 'SNOMED CT aliases', from: 'Source SNOMED CT ID', to: 'Destination SNOMED CT ID', ruleName: 'SNOMED CT alias' },
} as const;

type Group = keyof typeof groups;
type Rule = LibraryRedirects[Group][number];
const pageSize = 20;

function lookupId(value: string) {
  const { target } = redirectDestination(value.trim());
  return /^[0-9]{6,18}$/.test(target) ? target : undefined;
}

function useSnomedLabels(values: string[]) {
  const [terms, setTerms] = useState<Record<string, string | null>>({});
  const [failedBatch, setFailedBatch] = useState('');
  const batch = [...new Set(values.map(lookupId).filter(id => id && terms[id] === undefined))].sort().join(',');

  useEffect(() => {
    if (!batch || batch === failedBatch) return;
    const ids = batch.split(',');
    let cancelled = false;
    const timer = window.setTimeout(async () => {
      const result = await getSnomedLabels(ids).catch(() => null);
      if (cancelled) return;
      if (result) {
        setTerms(current => ({ ...current, ...Object.fromEntries(ids.map(id => [id, result[id] ?? null])) }));
      } else {
        setFailedBatch(batch);
      }
    }, 300);
    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [batch, failedBatch]);

  return {
    failed: Boolean(batch && batch === failedBatch),
    retry: () => setFailedBatch(''),
    label(value: string) {
      const id = lookupId(value);
      if (!id) return undefined;
      const term = terms[id];
      if (term === null) return 'No active term found';
      return term ?? (batch === failedBatch ? 'Term lookup unavailable' : 'Looking up term…');
    },
  };
}

export default function RedirectForm({ redirects, revision }: { redirects: LibraryRedirects; revision: string | null }) {
  const [saved, setSaved] = useState({ redirects, revision });
  const [rules, setRules] = useState(redirects);
  const [group, setGroup] = useState<Group>('articles');
  const [query, setQuery] = useState('');
  const [page, setPage] = useState(1);
  const [editor, setEditor] = useState<{ index: number | null; rule: Rule }>();
  const [fieldError, setFieldError] = useState('');
  const [message, setMessage] = useState<{ error?: string; status?: string }>({});
  const [pending, startTransition] = useTransition();
  const searchRef = useRef<HTMLInputElement>(null);
  const editTrigger = useRef<HTMLElement | null>(null);
  const activeRules = rules[group];
  const labels = groups[group];
  const dirty = (['articles', 'concepts'] as const).some(key => {
    const baseline = saved.redirects[key];
    return rules[key].length !== baseline.length || rules[key].some((rule, index) =>
      rule.from !== baseline[index].from || rule.to !== baseline[index].to);
  });

  const matches = useMemo(() => {
    const term = query.trim().toLowerCase();
    return activeRules
      .map((rule, index) => ({ rule, index }))
      .filter(({ rule }) => rule.from.toLowerCase().includes(term) || rule.to.toLowerCase().includes(term))
      .sort((a, b) => a.rule.from.localeCompare(b.rule.from, 'en'));
  }, [activeRules, query]);
  const totalPages = Math.max(1, Math.ceil(matches.length / pageSize));
  const currentPage = Math.min(page, totalPages);
  const start = (currentPage - 1) * pageSize;
  const visibleRows = matches.slice(start, start + pageSize);
  const conceptValues = group === 'concepts' ? visibleRows.flatMap(({ rule }) => [rule.from, rule.to]) : [];
  if (group === 'concepts' && editor) conceptValues.push(editor.rule.from, editor.rule.to);
  const terminology = useSnomedLabels(conceptValues);

  useEffect(() => {
    if (!dirty) return;
    const warn = (event: BeforeUnloadEvent) => event.preventDefault();
    window.addEventListener('beforeunload', warn);
    return () => window.removeEventListener('beforeunload', warn);
  }, [dirty]);

  function openEditor(index: number | null, trigger: HTMLElement) {
    editTrigger.current = trigger;
    setFieldError('');
    setEditor({ index, rule: index === null ? { from: '', to: '' } : activeRules[index] });
  }

  function apply(next: Rule[]) {
    setRules({ ...rules, [group]: next });
    setPage(currentPage);
    setEditor(undefined);
    setMessage({});
  }

  function save() {
    if (!dirty || pending || editor) return;
    setMessage({});
    startTransition(async () => {
      try {
        const result = await saveRedirects(rules, saved.revision);
        if (!result.data) {
          setMessage({ error: result.error });
          return;
        }
        setSaved(result.data);
        setRules(result.data.redirects);
        setMessage({ status: 'Saved. Public redirects update after the next library deployment.' });
      } catch {
        setMessage({ error: 'The save could not be confirmed. Reload to check the latest saved redirects.' });
      }
    });
  }

  return <div className="space-y-4">
    <p className="text-sm text-foreground-muted">
      Add a heading anchor such as <code>#ascending-colon</code> to link to a section.
      Redirects take effect after deployment when the destination is published.
    </p>
    <div role="group" aria-label="Redirect type" className="flex flex-wrap gap-2">
      {(Object.keys(groups) as Group[]).map(key => <Button key={key} aria-pressed={group === key}
        variant={group === key ? 'primary' : 'secondary'} onClick={() => { setGroup(key); setPage(1); }}>
        {groups[key].title} ({rules[key].length})
      </Button>)}
    </div>

    <div className="flex flex-wrap items-end gap-3">
      <FormField label="Search redirects" htmlFor="redirect-search" className="min-w-44 flex-1">
        <input ref={searchRef} id="redirect-search" type="search" className={fieldStyles}
          placeholder="Search source or destination" value={query}
          onChange={event => { setQuery(event.target.value); setPage(1); }} />
      </FormField>
      <Button variant="secondary" disabled={pending || activeRules.length >= libraryRedirectLimit}
        onClick={event => openEditor(null, event.currentTarget)}>Add {labels.ruleName}</Button>
    </div>
    {activeRules.length >= libraryRedirectLimit &&
      <p className="text-sm text-foreground-muted">Maximum of {libraryRedirectLimit} redirects reached for this type.</p>}
    {terminology.failed && <Button size="sm" variant="secondary" onClick={terminology.retry}>Retry term lookup</Button>}

    <div className="overflow-hidden rounded-lg border border-border">
      <table className="w-full table-fixed text-left text-sm" aria-label={labels.title}>
        <thead className="border-b border-border bg-surface">
          <tr>
            <th scope="col" className="px-3 py-2 font-medium">Source</th>
            <th scope="col" className="px-3 py-2 font-medium">Destination</th>
            <th scope="col" className="w-20 px-3 py-2"><span className="sr-only">Actions</span></th>
          </tr>
        </thead>
        <tbody className="divide-y divide-border">
          {visibleRows.map(({ rule, index }) => <tr key={index}>
            {(['from', 'to'] as const).map(field => <td key={field} className="px-3 py-2 wrap-anywhere">
              {rule[field]}
              {group === 'concepts' && <div className="text-xs text-foreground-muted">{terminology.label(rule[field])}</div>}
            </td>)}
            <td className="px-3 py-2 text-right">
              <Button size="sm" variant="ghost" disabled={pending} aria-label={`Edit ${rule.from}`}
                onClick={event => openEditor(index, event.currentTarget)}>Edit</Button>
            </td>
          </tr>)}
          {!matches.length && <tr><td colSpan={3} className="px-3 py-8 text-center text-foreground-muted">
            {activeRules.length ? 'No matching redirects.' : 'No redirects of this type.'}
          </td></tr>}
        </tbody>
      </table>
      <div className="flex flex-wrap items-center justify-between gap-2 border-t border-border px-3 py-2">
        <p aria-live="polite" className="text-sm tabular-nums text-foreground-muted">
          {matches.length ? `${start + 1}–${Math.min(start + pageSize, matches.length)} of ${matches.length}` : '0 results'}
          {query.trim() && ` (${activeRules.length} total)`}
        </p>
        {totalPages > 1 && <nav aria-label="Redirect pages" className="flex flex-wrap items-center gap-1">
          <Button size="sm" variant="ghost" disabled={currentPage === 1}
            onClick={() => setPage(currentPage - 1)}>Previous</Button>
          {paginationPageNumbers(currentPage, totalPages).map(number => typeof number === 'number' ?
            <Button key={number} size="sm" variant={number === currentPage ? 'secondary' : 'ghost'}
              aria-current={number === currentPage ? 'page' : undefined} aria-label={`Page ${number}`}
              onClick={() => setPage(number)}>{number}</Button> :
            <span key={number} aria-hidden="true">…</span>)}
          <Button size="sm" variant="ghost" disabled={currentPage === totalPages}
            onClick={() => setPage(currentPage + 1)}>Next</Button>
        </nav>}
      </div>
    </div>

    <div className="sticky bottom-0 flex flex-wrap items-center justify-between gap-3 border-t border-border bg-background py-3">
      <div className="text-sm">
        {message.error ? <p role="alert" className="text-red-700 dark:text-red-400">{message.error}</p> :
          <p role="status" className="text-foreground-muted">{message.status ?? (dirty ? 'Unsaved changes' : 'All changes saved')}</p>}
      </div>
      <Button onClick={save} disabled={!dirty || pending}>{pending ? 'Saving…' : 'Save redirects'}</Button>
    </div>

    {editor && <Modal title={`${editor.index === null ? 'Add' : 'Edit'} ${labels.ruleName}`}
      description="Changes are staged until you save the redirect list."
      closeOnOutside={false} onClose={() => setEditor(undefined)}
      restoreFocus={() => {
        editTrigger.current?.focus();
        if (document.activeElement === document.body) searchRef.current?.focus();
      }}>
      <form className="space-y-4 p-5" onSubmit={event => {
        event.preventDefault();
        const parsed = parseLibraryRedirectRule(group, editor.rule);
        if (!parsed.success) {
          setFieldError(`Enter a valid ${labels.from.toLowerCase()} and ${labels.to.toLowerCase()}. A destination may include a heading anchor.`);
          return;
        }
        const next = activeRules.slice();
        next[editor.index ?? next.length] = parsed.data;
        apply(next);
      }}>
        {(['from', 'to'] as const).map(field => <FormField key={field} label={labels[field]} htmlFor={`redirect-${field}`}>
          <input id={`redirect-${field}`} className={fieldStyles} value={editor.rule[field]}
            aria-describedby={group === 'concepts' ? `redirect-${field}-term` : undefined}
            data-dialog-focus={field === 'from' ? '' : undefined} required maxLength={field === 'from' ? 160 : 321}
            onChange={event => {
              setFieldError('');
              setEditor({ ...editor, rule: { ...editor.rule, [field]: event.target.value } });
            }} />
          {group === 'concepts' && <p id={`redirect-${field}-term`} aria-live="polite" className="mt-1 text-xs text-foreground-muted">
            {terminology.label(editor.rule[field])}
          </p>}
        </FormField>)}
        {fieldError && <p role="alert" className="text-red-700 dark:text-red-400">{fieldError}</p>}
        <div className="flex flex-wrap items-center justify-end gap-2">
          {editor.index !== null && <Button variant="ghost" className="mr-auto"
            onClick={() => {
              editTrigger.current = null;
              apply(activeRules.filter((_, index) => index !== editor.index));
            }}>Remove</Button>}
          <Button variant="ghost" onClick={() => setEditor(undefined)}>Cancel</Button>
          <Button type="submit">{editor.index === null ? 'Add redirect' : 'Apply changes'}</Button>
        </div>
      </form>
    </Modal>}
  </div>;
}
