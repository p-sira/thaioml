'use client';

import { useId, useRef, useState } from 'react';
import { FormField, fieldStyles } from '@/components/ui/FormField';
import { editorialDivisions } from '@/lib/editorial-taxonomy';

export default function EditorialFolderPicker({ disabled, sectionsOnly = false, onSelect }: {
  disabled?: boolean;
  sectionsOnly?: boolean;
  onSelect: (division: string, section?: string) => void;
}) {
  const id = useId();
  const selectRef = useRef<HTMLSelectElement>(null);
  const [division, setDivision] = useState('');
  const options = division
    ? (editorialDivisions.get(division) ?? []).map(section => [`${division} / ${section}`, section] as const)
    : [...editorialDivisions]
      .filter(([, sections]) => !sectionsOnly || sections.length > 0)
      .map(([label]) => [label, label] as const);

  function select(value: string) {
    if (division) {
      onSelect(division, value);
      setDivision('');
    } else if (editorialDivisions.get(value)?.length) {
      setDivision(value);
    } else {
      onSelect(value);
    }
  }

  return (
    <div className="space-y-1">
      <FormField label={division ? `${division} section` : 'Editorial division'} htmlFor={id}>
        <select ref={selectRef} id={id} className={fieldStyles} disabled={disabled} value=""
          onChange={event => select(event.target.value)}>
          <option value="" disabled>{division ? 'Select a section' : 'Select a division'}</option>
          {options.map(([value, label]) => <option key={value} value={value}>{label}</option>)}
        </select>
      </FormField>
      {division && (
        <div className="flex flex-wrap gap-x-4 gap-y-1 text-sm">
          <button type="button" className="text-accent hover:underline" disabled={disabled}
            onClick={() => { selectRef.current?.focus(); setDivision(''); }}>
            Change division
          </button>
          {!sectionsOnly && (
            <button type="button" className="text-accent hover:underline" disabled={disabled}
              onClick={() => { selectRef.current?.focus(); onSelect(division); setDivision(''); }}>
              Add {division} only
            </button>
          )}
        </div>
      )}
    </div>
  );
}

export function EditorialFolderLabels({ labels, onRemove, disabled }: {
  labels: string[];
  onRemove?: (label: string) => void;
  disabled?: boolean;
}) {
  if (!labels.length) return null;
  return (
    <ul className="flex flex-wrap gap-1">
      {labels.map(label => (
        <li key={label} className="flex items-center gap-1 rounded-md border border-border px-2 py-1 text-xs">
          {label}
          {onRemove && (
            <button type="button" aria-label={`Remove ${label}`} className="px-1 text-foreground-muted hover:text-foreground"
              disabled={disabled} onClick={() => onRemove(label)}>
              ×
            </button>
          )}
        </li>
      ))}
    </ul>
  );
}
