'use client';

import { useState } from 'react';
import { Modal } from '@/components/ui/Modal';
import { getSnomedSuggestion, type SnomedCandidate } from '@/app/actions/medical';
import SnomedCandidateList from './SnomedCandidateList';

export default function TermSearchDialog({ onInsert, onClose, mapping }: {
  onInsert: (id: string, term: string) => void;
  onClose: () => void;
  mapping?: {
    phrase: string;
    onChange?: (phrase: string) => void;
    matchCase: boolean;
    onMatchCaseChange: (matchCase: boolean) => void;
    current?: { id: string; term: string };
    error?: string;
  };
}) {
  const [query, setQuery] = useState(mapping?.phrase ?? '');
  const [candidates, setCandidates] = useState<SnomedCandidate[]>([]);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [useCurrent, setUseCurrent] = useState(Boolean(mapping?.current));
  const result = candidates.find(candidate => candidate.id === selectedId) ?? (useCurrent ? mapping?.current : undefined);
  const [searchMode, setSearchMode] = useState<'database' | 'translate' | null>(null);
  const busy = searchMode !== null;
  const [error, setError] = useState('');

  function changeQuery(value: string) {
    setUseCurrent(false);
    setQuery(value);
    setCandidates([]);
    setSelectedId(null);
    setError('');
  }

  async function search(mode: 'database' | 'translate') {
    if (busy || !query.trim()) return;
    setSearchMode(mode);
    setUseCurrent(false);
    setCandidates([]);
    setSelectedId(null);
    setError('');
    try {
      const data = await getSnomedSuggestion(query.trim(), mode);
      if ('error' in data) {
        setError(data.error);
      } else if (!data.candidates.length) {
        setError('No matching SNOMED CT concept found.');
      } else {
        setCandidates(data.candidates);
        if (data.candidates.length === 1) setSelectedId(data.candidates[0].id);
      }
    } catch {
      setError('SNOMED CT search failed. Try another term or try again later.');
    } finally {
      setSearchMode(null);
    }
  }

  return (
    <Modal title={mapping ? 'Link all occurrences' : 'SNOMED CT search'} onClose={onClose}>
      <div className="space-y-4 p-5">
        {mapping && <div className="space-y-2">
          <label htmlFor="term-mapping-phrase" className="block text-xs font-medium">Text to link</label>
          <input id="term-mapping-phrase" data-dialog-focus={mapping.onChange ? true : undefined} value={mapping.phrase}
            readOnly={!mapping.onChange} disabled={busy} onChange={event => {
              const value = event.target.value;
              if (!query.trim() || query === mapping.phrase) changeQuery(value);
              mapping.onChange?.(value);
            }} className="w-full rounded border border-border bg-background p-2" />
          <label className="flex items-center gap-2 text-sm">
            <input type="checkbox" checked={mapping.matchCase} onChange={event => mapping.onMatchCaseChange(event.target.checked)} />
            Match case
          </label>
          <p className="text-xs text-foreground-muted">{mapping.matchCase ? 'Matches only the specified capitalization.' : 'Matches the phrase regardless of capitalization.'} Existing links are preserved.</p>
          {mapping.error && <p role="alert" className="text-red-600 dark:text-red-400">{mapping.error}</p>}
        </div>}
        <form onSubmit={event => {
          event.preventDefault();
          void search('database');
        }} className="space-y-2">
          <label htmlFor="term-search-input" className="block text-xs font-medium">Medical term</label>
          <div className="flex gap-2">
            <input id="term-search-input" data-dialog-focus={!mapping?.onChange ? true : undefined} value={query} disabled={busy}
              onChange={event => changeQuery(event.target.value)}
              className="min-w-0 flex-1 rounded border border-border bg-background p-2" />
            <button type="submit" disabled={busy || !query.trim()} className="rounded bg-foreground text-background px-3 disabled:opacity-50">{searchMode === 'database' ? 'Searching…' : 'Search'}</button>
          </div>
          <button type="button" disabled={busy || !query.trim()} onClick={() => void search('translate')}
            className="text-sm underline disabled:opacity-50">{searchMode === 'translate' ? 'Translating and searching…' : 'Translate and search'}</button>
        </form>
        {useCurrent && mapping?.current && <p className="text-xs text-foreground-muted">Current concept: {mapping.current.term || 'SNOMED CT'} ({mapping.current.id})</p>}
        {error && <p role="alert" className="text-red-600 dark:text-red-400">{error}</p>}
        {candidates.length > 1 && <p>Select the intended SNOMED CT concept.</p>}
        {candidates.length > 0 && <SnomedCandidateList candidates={candidates}
          selectedId={selectedId} onSelect={candidate => setSelectedId(candidate.id)} />}
        <div className="flex justify-end gap-2">
          <button type="button" onClick={onClose} className="rounded px-3 py-2 hover:bg-border/60">Cancel</button>
          <button type="button" disabled={!result || busy || Boolean(mapping && (!mapping.phrase.trim() || mapping.error))} onClick={() => { if (result) onInsert(result.id, result.term); }} className="rounded bg-foreground text-background px-3 py-2 disabled:opacity-50">{mapping ? 'Save link' : 'Insert term'}</button>
        </div>
      </div>
    </Modal>
  );
}
