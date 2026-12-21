'use client';

import { useLayoutEffect, useRef, useState, type RefObject } from 'react';
import { Popover, PopoverContent, PopoverTrigger } from 'fumadocs-ui/components/ui/popover';
import { ChevronDown } from 'lucide-react';
import { z } from 'zod';
import { Modal } from '@/components/ui/Modal';
import { Button } from '@/components/ui/Button';
import { getSnomedSuggestion, type SnomedCandidate } from '@/app/actions/medical';
import { needsReload, requestStudioReload, studioChanged } from '@/lib/studio-version';
import { conceptId } from '@/lib/terminology';
import SnomedCandidateList, { SnomedCandidateLabel } from './SnomedCandidateList';
import { markSnomedRequest } from './useSnomedWarmup';

export interface TermMappingFields {
  phrase: string;
  onChange?: (phrase: string) => void;
  matchCase: boolean;
  onMatchCaseChange: (matchCase: boolean) => void;
  error?: string;
}

export const termSearchSnapshot = z.object({
  query: z.string(),
  candidates: z.array(z.object({ id: z.string().refine(id => conceptId(id) === id), term: z.string(), fsn: z.string() })),
  selectedId: z.string().nullable(),
  useCurrent: z.boolean(),
  selection: z.tuple([z.number().int().nonnegative(), z.number().int().nonnegative()]).optional(),
});

export type TermSearchSnapshot = z.infer<typeof termSearchSnapshot>;

interface TermSearchProps {
  resumeFailed?: boolean;
  initialSearch?: TermSearchSnapshot;
  searchSnapshotRef?: RefObject<TermSearchSnapshot | null>;
  onInsert: (id: string, term: string) => void;
  onClose: () => void;
}

export default function TermSearchDialog(props: TermSearchProps) {
  return (
    <Modal title="SNOMED CT search" onClose={props.onClose}>
      <div className="p-5">
        <TermSearchForm {...props} submitLabel="Insert term" />
      </div>
    </Modal>
  );
}

export function TermSearchForm({
  onInsert, onClose, onRemove, mapping, current, initialSearch, resumeFailed, searchSnapshotRef, initialQuery = '', submitLabel, autoFocus = true, candidateDropdown = false,
}: TermSearchProps & {
  onRemove?: () => void;
  mapping?: TermMappingFields;
  current?: { id: string; term: string };
  initialQuery?: string;
  submitLabel: string;
  autoFocus?: boolean;
  candidateDropdown?: boolean;
}) {
  const focusPhrase = autoFocus && Boolean(mapping?.onChange) && !initialQuery;
  const [query, setQuery] = useState(initialSearch?.query ?? initialQuery);
  const [candidates, setCandidates] = useState<SnomedCandidate[]>(initialSearch?.candidates ?? []);
  const [selectedId, setSelectedId] = useState<string | null>(initialSearch?.selectedId ?? null);
  const [dropdownOpen, setDropdownOpen] = useState(false);
  const [useCurrent, setUseCurrent] = useState(initialSearch?.useCurrent ?? Boolean(current));
  const selected = candidates.find(candidate => candidate.id === selectedId);
  const result = selected ?? (useCurrent ? current : undefined);
  const [isSearching, setIsSearching] = useState(false);
  const busy = isSearching;
  const [error, setError] = useState('');
  const [stale, setStale] = useState(false);
  const inputRef = useRef<HTMLInputElement>(null);

  useLayoutEffect(() => {
    if (initialSearch?.selection) inputRef.current?.setSelectionRange(...initialSearch.selection);
  }, [initialSearch]);

  useLayoutEffect(() => {
    if (!searchSnapshotRef) return;
    const input = inputRef.current;
    const selection = input && input.selectionStart !== null && input.selectionEnd !== null
      ? [input.selectionStart, input.selectionEnd] as [number, number]
      : undefined;
    searchSnapshotRef.current = { query, candidates, selectedId, useCurrent, selection };
    return () => { searchSnapshotRef.current = null; };
  }, [searchSnapshotRef, query, candidates, selectedId, useCurrent]);

  function changeQuery(value: string) {
    setDropdownOpen(false);
    setUseCurrent(false);
    setQuery(value);
    setCandidates([]);
    setSelectedId(null);
    setError('');
  }

  async function search() {
    if (busy || !query.trim()) return;
    setDropdownOpen(false);
    setIsSearching(true);
    setUseCurrent(false);
    setCandidates([]);
    setSelectedId(null);
    setError('');
    try {
      const data = await getSnomedSuggestion(query.trim(), 'database');
      if (!('error' in data)) markSnomedRequest();
      if ('error' in data) {
        setError(data.error);
      } else if (!data.candidates.length) {
        setError('No matching SNOMED CT concept found.');
      } else {
        setCandidates(data.candidates);
        if (data.candidates.length === 1) setSelectedId(data.candidates[0].id);
      }
    } catch (error) {
      if (needsReload(error) || await studioChanged()) {
        requestStudioReload();
        setStale(true);
      } else {
        setError('SNOMED CT search failed. Try another term or try again later.');
      }
    } finally {
      setIsSearching(false);
    }
  }

  const searchError = stale
    ? searchSnapshotRef && !resumeFailed
      ? 'Studio has updated. Pause editing to let Studio reload and reopen this search.'
      : 'Studio has updated. Copy your search, close this dialog, and use Studio’s reload prompt.'
    : error;
  return (
    <div className="space-y-4" data-studio-resumable={searchSnapshotRef ? '' : undefined} data-studio-pending={busy ? '' : undefined}>
      {mapping && <div className="space-y-2">
        <label htmlFor="term-mapping-phrase" className="block text-xs font-medium">Text to link</label>
        <input id="term-mapping-phrase" data-dialog-focus={focusPhrase ? true : undefined} value={mapping.phrase}
          readOnly={!mapping.onChange} disabled={busy} onChange={event => {
            const value = event.target.value;
            if (!query.trim() || query === mapping.phrase) changeQuery(value);
            mapping.onChange?.(value);
          }} className="w-full rounded border border-border bg-background p-2" />
        <label className="flex items-center gap-2 text-sm">
          <input type="checkbox" checked={mapping.matchCase} onChange={event => mapping.onMatchCaseChange(event.target.checked)} />
          Match case
        </label>
        <p className="text-xs text-foreground-muted">Applies to matching text throughout the article. Existing links are preserved.</p>
        {mapping.error && <p role="alert" className="text-red-600 dark:text-red-400">{mapping.error}</p>}
      </div>}
      <form onSubmit={event => {
        event.preventDefault();
        event.stopPropagation();
        void search();
      }} className="space-y-2">
        <label htmlFor="term-search-input" className="block text-xs font-medium">Medical term or SNOMED CT ID</label>
        <div className="flex gap-2">
          <input ref={inputRef} id="term-search-input"
            onSelect={event => {
              const input = event.currentTarget;
              if (searchSnapshotRef?.current && input.selectionStart !== null && input.selectionEnd !== null) {
                searchSnapshotRef.current.selection = [input.selectionStart, input.selectionEnd];
              }
            }}
            data-dialog-focus={autoFocus && !focusPhrase ? true : undefined} value={query} disabled={busy}
            onChange={event => changeQuery(event.target.value)}
            className="min-w-0 flex-1 rounded border border-border bg-background p-2" />
          <button type="submit" disabled={busy || !query.trim()} className="rounded bg-foreground text-background px-3 disabled:opacity-50">{busy ? 'Searching…' : 'Search'}</button>
        </div>
      </form>
      {useCurrent && current && <p className="text-xs text-foreground-muted">Current concept: {current.term || 'SNOMED CT'} ({current.id})</p>}
      {searchError && <p role="alert" className="text-red-600 dark:text-red-400">{searchError}</p>}
      {candidates.length > 0 && (candidateDropdown ? (
        <Popover open={dropdownOpen} onOpenChange={setDropdownOpen}>
          <PopoverTrigger className="flex w-full items-center justify-between gap-2 rounded-md border border-border bg-background p-2 text-left hover:border-accent">
            {selected ? <SnomedCandidateLabel candidate={selected} /> : 'Select a SNOMED CT concept'}
            <ChevronDown aria-hidden="true" className="size-4 shrink-0 text-foreground-muted" />
          </PopoverTrigger>
          <PopoverContent align="start" aria-label="SNOMED CT concepts"
            className="z-[60] w-(--radix-popover-trigger-width) min-w-0 border-border bg-surface text-foreground backdrop-blur-none">
            <SnomedCandidateList candidates={candidates} selectedId={selectedId}
              onSelect={candidate => {
                setSelectedId(candidate.id);
                setDropdownOpen(false);
              }} />
          </PopoverContent>
        </Popover>
      ) : (
        <>
          {candidates.length > 1 && <p>Select the intended SNOMED CT concept.</p>}
          <SnomedCandidateList candidates={candidates} selectedId={selectedId} onSelect={candidate => setSelectedId(candidate.id)} />
        </>
      ))}
      <div className="flex flex-wrap items-center justify-end gap-2">
        {onRemove && <Button variant="ghost" onClick={onRemove} className="mr-auto text-red-600 hover:bg-red-500/10 dark:text-red-400">Remove link</Button>}
        <Button variant="ghost" onClick={onClose}>Cancel</Button>
        <Button disabled={!result || busy || Boolean(mapping && (!mapping.phrase.trim() || mapping.error))}
          onClick={() => { if (result) onInsert(result.id, result.term); }}>
          {submitLabel}
        </Button>
      </div>
    </div>
  );
}
