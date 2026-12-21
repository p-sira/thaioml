'use client';

import { useRef, useState, useTransition } from 'react';
import { Button } from '@/components/ui/Button';
import { fieldStyles, FormField } from '@/components/ui/FormField';
import type { LibraryRedirects } from '@/lib/library-redirects';
import { saveRedirects } from './actions';

const groups = [
  { key: 'articles', title: 'Article URLs', from: 'Old article slug', to: 'Destination article slug' },
  { key: 'concepts', title: 'SNOMED CT aliases', from: 'Source SNOMED CT ID', to: 'Destination SNOMED CT ID' },
] as const;

type Group = typeof groups[number]['key'];
type Row = LibraryRedirects[Group][number] & { key: number };
const initialRows = (rules: LibraryRedirects) => ({
  articles: rules.articles.map((rule, key) => ({ ...rule, key })),
  concepts: rules.concepts.map((rule, key) => ({ ...rule, key })),
});
const serialize = (rows: Record<Group, Row[]>): LibraryRedirects => ({
  articles: rows.articles.map(({ from, to }) => ({ from, to })),
  concepts: rows.concepts.map(({ from, to }) => ({ from, to })),
});

export default function RedirectForm({ redirects, revision }: { redirects: LibraryRedirects; revision: string | null }) {
  const [saved, setSaved] = useState({ redirects, revision });
  const [rows, setRows] = useState(() => initialRows(redirects));
  const [message, setMessage] = useState<{ error?: string; status?: string }>({});
  const [pending, startTransition] = useTransition();
  const nextKey = useRef(Math.max(redirects.articles.length, redirects.concepts.length));
  const edited = serialize(rows);
  const dirty = JSON.stringify(edited) !== JSON.stringify(saved.redirects);

  function update(group: Group, next: Row[]) {
    setRows(current => ({ ...current, [group]: next }));
    setMessage({});
  }

  return <form className="space-y-6" onSubmit={event => {
    event.preventDefault();
    if (!dirty || pending) return;
    setMessage({});
    startTransition(async () => {
      try {
        const result = await saveRedirects(edited, saved.revision);
        if (!result.data) {
          setMessage({ error: result.error });
          return;
        }
        setSaved(result.data);
        setRows(initialRows(result.data.redirects));
        nextKey.current = Math.max(result.data.redirects.articles.length, result.data.redirects.concepts.length);
        setMessage({ status: 'Saved. Public redirects update after the next library deployment.' });
      } catch {
        setMessage({ error: 'The save could not be confirmed. Reload to check the latest saved redirects.' });
      }
    });
  }}>
    <p className="text-sm text-foreground-muted">
      Append a heading anchor to link to a section, for example <code>71854001#ascending-colon</code>.
      Redirects activate when the destination is published.
    </p>
    {groups.map(group => <fieldset key={group.key} disabled={pending} className="space-y-3 rounded-lg border border-border p-4">
      <legend className="px-1 font-semibold">{group.title}</legend>
      {rows[group.key].length === 0 && <p className="text-sm text-foreground-muted">No redirects.</p>}
      {rows[group.key].map(row => <div key={row.key} className="grid items-end gap-2 sm:grid-cols-[1fr_1fr_auto]">
        {(['from', 'to'] as const).map(field => {
          const id = `${group.key}-${row.key}-${field}`;
          return <FormField key={field} label={group[field]} htmlFor={id}>
            <input id={id} className={fieldStyles} value={row[field]} required maxLength={321}
              onChange={event => update(group.key, rows[group.key].map(item =>
                item.key === row.key ? { ...item, [field]: event.target.value } : item))} />
          </FormField>;
        })}
        <Button variant="ghost" aria-label={`Remove redirect ${row.from || 'row'}`}
          onClick={() => update(group.key, rows[group.key].filter(item => item.key !== row.key))}>Remove</Button>
      </div>)}
      <Button variant="secondary" onClick={() => {
        update(group.key, [...rows[group.key], { from: '', to: '', key: nextKey.current++ }]);
      }}>Add {group.key === 'articles' ? 'article redirect' : 'SNOMED CT alias'}</Button>
    </fieldset>)}
    {message.error && <p role="alert" className="text-sm text-red-700 dark:text-red-400">{message.error}</p>}
    {message.status && <p role="status" className="text-sm text-foreground">{message.status}</p>}
    <Button type="submit" disabled={!dirty || pending}>{pending ? 'Saving…' : 'Save redirects'}</Button>
  </form>;
}
