'use client';

import type { SnomedCandidate } from '@/app/actions/medical';

export function SnomedCandidateLabel({ candidate }: { candidate: SnomedCandidate }) {
  return (
    <span className="block min-w-0 wrap-anywhere">
      <span className="block font-medium">{candidate.term}</span>
      {candidate.fsn !== candidate.term && (
        <span className="block text-sm text-foreground-muted">{candidate.fsn}</span>
      )}
      <span className="block text-xs text-foreground-muted">SNOMED CT {candidate.id}</span>
    </span>
  );
}

export default function SnomedCandidateList({ candidates, selectedId, onSelect }: {
  candidates: SnomedCandidate[];
  selectedId?: string | null;
  onSelect: (candidate: SnomedCandidate) => void;
}) {
  return (
    <div className="max-h-64 overflow-y-auto space-y-2" aria-label="SNOMED CT candidates">
      {candidates.map(candidate => (
        <button key={candidate.id} type="button"
          aria-pressed={selectedId === undefined ? undefined : selectedId === candidate.id}
          onClick={() => onSelect(candidate)}
          className={`w-full rounded border p-3 text-left hover:bg-border/40 ${selectedId === candidate.id ? 'border-accent bg-border/30' : 'border-border'}`}>
          <SnomedCandidateLabel candidate={candidate} />
        </button>
      ))}
    </div>
  );
}
