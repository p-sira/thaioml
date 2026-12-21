'use client';

import { useState } from 'react';
import { X } from 'lucide-react';

export default function SynonymEditor({ values, disabled, onChange }: {
  values: string[];
  disabled: boolean;
  onChange: (values: string[]) => void;
}) {
  const [input, setInput] = useState('');
  const alias = input.trim();
  const add = () => {
    if (disabled || !alias || values.includes(alias)) return;
    onChange([...values, alias]);
    setInput('');
  };
  return <div className="space-y-2" data-studio-pending={input ? '' : undefined}>
    <label htmlFor="studio-synonym" className="block text-sm font-medium text-foreground">Synonyms and abbreviations</label>
    <p className="text-xs text-foreground-muted">Alternative names for this article’s concept. Other concepts may share an abbreviation.</p>
    <div className="flex flex-wrap gap-1">
      {values.map((value, index) => <span key={index} className="inline-flex items-center gap-1 rounded-md bg-surface border border-border px-2 py-1 text-sm break-all">
        {value}
        {!disabled && <button type="button" aria-label={`Remove synonym ${value}`} onClick={() => onChange(values.filter((_, i) => i !== index))} className="text-foreground-muted hover:text-foreground"><X className="w-3 h-3" /></button>}
      </span>)}
    </div>
    {!disabled && <div className="flex gap-2">
      <input id="studio-synonym" value={input} onChange={event => setInput(event.target.value)} onKeyDown={event => {
        if (event.key === 'Enter') { event.preventDefault(); add(); }
      }} className="min-w-0 flex-1 px-3 py-1.5 border border-border rounded-md bg-background text-foreground text-sm" placeholder="e.g. DM" />
      <button type="button" disabled={!alias || values.includes(alias)} onClick={add} className="px-2 py-1 rounded border border-border disabled:opacity-50">Add synonym</button>
    </div>}
  </div>;
}
