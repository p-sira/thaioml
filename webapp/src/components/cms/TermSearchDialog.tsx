'use client';

import { useEffect, useRef, useState } from 'react';
import { getSnomedSuggestion, type SnomedCandidate } from '@/app/actions/medical';
import SnomedCandidateList from './SnomedCandidateList';

export default function TermSearchDialog({ onInsert, onClose }: {
  onInsert: (id: string, term: string) => void;
  onClose: () => void;
}) {
  const inputRef = useRef<HTMLInputElement>(null);
  const [query, setQuery] = useState('');
  const [candidates, setCandidates] = useState<SnomedCandidate[]>([]);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const result = candidates.find(candidate => candidate.id === selectedId);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => { inputRef.current?.focus(); }, []);

  async function search(event: React.FormEvent) {
    event.preventDefault();
    if (busy || !query.trim()) return;
    setBusy(true);
    setCandidates([]);
    setSelectedId(null);
    setError('');
    try {
      const data = await getSnomedSuggestion(query.trim());
      if (!data.candidates.length) {
        setError('No matching SNOMED CT concept found.');
      } else {
        setCandidates(data.candidates);
        if (data.candidates.length === 1) setSelectedId(data.candidates[0].id);
      }
    } catch {
      setError('SNOMED CT search failed. Try another term or try again later.');
    } finally {
      setBusy(false);
    }
  }

  return (
    <div role="dialog" aria-modal="true" aria-labelledby="term-search-title"
      className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/45 backdrop-blur-2xs"
      onClick={event => { if (event.target === event.currentTarget) onClose(); }}
      onKeyDown={event => { if (event.key === 'Escape') { event.preventDefault(); onClose(); } }}>
      <div className="w-full max-w-md rounded-xl border border-border bg-surface p-5 shadow-2xl text-sm text-foreground space-y-4">
        <h3 id="term-search-title" className="font-semibold text-foreground-strong">SNOMED CT search</h3>
        <form onSubmit={search} className="space-y-2">
          <label htmlFor="term-search-input" className="block text-xs font-medium">Medical term</label>
          <div className="flex gap-2">
            <input id="term-search-input" ref={inputRef} value={query} disabled={busy}
              onChange={event => { setQuery(event.target.value); setCandidates([]); setSelectedId(null); setError(''); }}
              className="min-w-0 flex-1 rounded border border-border bg-background p-2" />
            <button type="submit" disabled={busy || !query.trim()} className="rounded bg-foreground text-background px-3 disabled:opacity-50">{busy ? 'Searching…' : 'Search'}</button>
          </div>
        </form>
        {error && <p role="alert" className="text-red-600 dark:text-red-400">{error}</p>}
        {candidates.length > 1 && <p>Select the intended SNOMED CT concept.</p>}
        {candidates.length > 0 && <SnomedCandidateList candidates={candidates}
          selectedId={selectedId} onSelect={candidate => setSelectedId(candidate.id)} />}
        <div className="flex justify-end gap-2">
          <button type="button" onClick={onClose} className="rounded px-3 py-2 hover:bg-border/60">Cancel</button>
          <button type="button" disabled={!result || busy} onClick={() => { if (result) onInsert(result.id, result.term); }} className="rounded bg-foreground text-background px-3 py-2 disabled:opacity-50">Insert term</button>
        </div>
      </div>
    </div>
  );
}
