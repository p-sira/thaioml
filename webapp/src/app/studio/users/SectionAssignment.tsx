'use client';

import { needsReload, reloadMessage } from '@/lib/studio-version';
import { useState, type FormEvent } from 'react';
import { assignEditorialSections } from '@/app/actions/editorial-roles';
import EditorialFolderPicker, { EditorialFolderLabels } from '@/components/cms/EditorialFolderPicker';
import { Button } from '@/components/ui/Button';

export default function SectionAssignment({ userId, initialSections, isSelf }: {
  userId: string;
  initialSections: string[];
  isSelf: boolean;
}) {
  const [sections, setSections] = useState(initialSections);
  const [selected, setSelected] = useState<string[]>([]);
  const [saving, setSaving] = useState(false);
  const [message, setMessage] = useState<{ error: string | null } | null>(null);

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (isSelf || saving || !selected.length) return;
    setSaving(true);
    setMessage(null);
    try {
      const result = await assignEditorialSections(userId, selected);
      if (!result.error && result.sections) {
        setSections(result.sections);
        setSelected([]);
      }
      setMessage(result);
    } catch (error) {
      setMessage({ error: needsReload(error) ? reloadMessage : 'Could not assign sections. Please try again.' });
    } finally {
      setSaving(false);
    }
  }

  return (
    <form onSubmit={submit} className="space-y-3 border-t border-border pt-3">
      <p className="text-sm text-foreground-muted">Current editorial sections: {sections.join(', ') || 'None'}</p>
      {isSelf ? <p className="text-xs text-foreground-muted">Another eligible editor must assign your editorial sections.</p> : <>
        <EditorialFolderLabels labels={selected} disabled={saving}
          onRemove={section => setSelected(current => current.filter(label => label !== section))} />
        <EditorialFolderPicker sectionsOnly disabled={saving} onSelect={(_, section) => {
          if (!section || [...sections, ...selected].some(label => label.toLowerCase() === section.toLowerCase())) return;
          setSelected(current => [...current, section]);
          setMessage(null);
        }} />
        <Button type="submit" size="sm" disabled={saving || !selected.length}>{saving ? 'Assigning…' : 'Assign Sections'}</Button>
      </>}
      {message && <p role={message.error ? 'alert' : 'status'} className="text-sm">{message.error || 'Sections assigned.'}</p>}
    </form>
  );
}
