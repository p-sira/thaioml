'use client';

import { useId, useRef, useState, type ReactNode } from 'react';
import { Link as LinkIcon } from 'lucide-react';
import type { PhrasingContent } from 'mdast';
import { citationSyntax, type ArticleReference } from '@/lib/citations';
import { escapeMarkerMarkdown, markerNoteContent, type MarkerNoteFormat } from '@/lib/marker-note';
import { snomedLinkId } from '@/lib/terminology';
import InlineFormatButtons from './InlineFormatButtons';
import TermSearchDialog from './TermSearchDialog';

function displayNode(node: PhrasingContent, key: number, numbers: ReadonlyMap<string, number>): ReactNode {
  switch (node.type) {
    case 'text':
      return node.data?.markerCitationIds
        ? <sup key={key}>[{node.data.markerCitationIds.map(id => numbers.get(id) ?? `@${id}`).join(', ')}]</sup>
        : node.value;
    case 'strong':
      return <strong key={key}>{node.children.map((child, index) => displayNode(child, index, numbers))}</strong>;
    case 'emphasis':
      return <em key={key}>{node.children.map((child, index) => displayNode(child, index, numbers))}</em>;
    case 'inlineCode':
      return <code key={key}>{node.value}</code>;
    case 'link':
      return <a key={key} className="text-accent underline" href={`/studio/concept/${snomedLinkId(node.url)}`}
        target="_blank" rel="noreferrer">{node.children.map((child, index) => displayNode(child, index, numbers))}</a>;
    default:
      return null;
  }
}

export function MarkerNotePreview({ text, format, numbers }: {
  text: string;
  format?: MarkerNoteFormat;
  numbers: ReadonlyMap<string, number>;
}) {
  return <div className="whitespace-pre-wrap break-words" aria-label="Marker note preview">
    {markerNoteContent(text, format).map((node, index) => displayNode(node, index, numbers))}
  </div>;
}

export default function MarkerNoteEditor({ label, text, format, onChange, references, numbers }: {
  label: string;
  text: string;
  format?: MarkerNoteFormat;
  onChange: (text: string, format?: MarkerNoteFormat) => void;
  references: ArticleReference[];
  numbers: ReadonlyMap<string, number>;
}) {
  const id = useId();
  const field = useRef<HTMLTextAreaElement>(null);
  const [searchTerm, setSearchTerm] = useState(false);

  function insert(makeText: (selected: string) => string, selectOffset?: number) {
    const input = field.current;
    if (!input) return;
    const { selectionStart, selectionEnd } = input;
    const prepare = format ? (value: string) => value : escapeMarkerMarkdown;
    const before = prepare(text.slice(0, selectionStart));
    const selected = prepare(text.slice(selectionStart, selectionEnd));
    const after = prepare(text.slice(selectionEnd));
    const insertion = makeText(selected);
    onChange(before + insertion + after, 'markdown');
    requestAnimationFrame(() => {
      if (!input.isConnected) return;
      input.focus();
      const offset = before.length + (selectOffset ?? insertion.length);
      input.setSelectionRange(offset, selectOffset === undefined ? offset : offset + selected.length);
    });
  }

  function emphasis(delimiter: string) {
    insert(selected => delimiter + selected + delimiter, delimiter.length);
  }

  return (
    <div>
      <label className="block font-medium" htmlFor={id}>{label}</label>
      <div className="mt-1 flex flex-wrap items-center gap-1" role="group" aria-label="Marker formatting">
        <InlineFormatButtons onBold={() => emphasis('**')} onItalic={() => emphasis('*')} />
        <button type="button" title="Insert SNOMED link" aria-label="Insert SNOMED link" aria-haspopup="dialog"
          className="rounded p-1.5 text-foreground-muted hover:bg-border/60 hover:text-foreground"
          onMouseDown={event => event.preventDefault()} onClick={() => setSearchTerm(true)}>
          <LinkIcon className="h-4 w-4" />
        </button>
        <select aria-label="Insert citation" value="" disabled={!references.length}
          className="max-w-full rounded border border-border bg-surface p-1 text-sm"
          onChange={event => {
            const id = event.target.value;
            if (references.some(reference => reference.id === id)) {
              insert(selected => selected + (selected ? ' ' : '') + citationSyntax([id]));
            }
          }}>
          <option value="" disabled>Insert citation</option>
          {references.map(reference => <option key={reference.id} value={reference.id}>{reference.id} · {reference.text}</option>)}
        </select>
      </div>
      <textarea id={id} ref={field} data-dialog-focus required rows={4}
        className="mt-1 w-full rounded-md border border-border bg-surface px-3 py-2"
        value={text} onChange={event => onChange(event.target.value, format)}
        onKeyDown={event => {
          if (!(event.ctrlKey || event.metaKey) || event.altKey || !['b', 'i'].includes(event.key.toLowerCase())) return;
          event.preventDefault();
          emphasis(event.key.toLowerCase() === 'b' ? '**' : '*');
        }} />
      {format && <MarkerNotePreview text={text} format={format} numbers={numbers} />}
      {searchTerm && <TermSearchDialog onClose={() => setSearchTerm(false)} onInsert={(id, term) => {
        if (!/^\d+$/.test(id)) return;
        insert(selected => `[${selected || escapeMarkerMarkdown(term)}](snomed:${id})`);
        setSearchTerm(false);
      }} />}
    </div>
  );
}
