'use client';

import { useState, type FormEvent } from 'react';
import { assignEditorialSections } from '@/app/actions/editorial-roles';
import { Button } from '@/components/ui/Button';
import { FormField, fieldStyles } from '@/components/ui/FormField';
import { editorialSectionsInputLimit } from '@/lib/editorial-roles';

export default function SectionAssignment({ userId, initialSections, isSelf }: {
  userId: string;
  initialSections: string[];
  isSelf: boolean;
}) {
  const [sections, setSections] = useState(initialSections);
  const [labels, setLabels] = useState('');
  const [saving, setSaving] = useState(false);
  const [message, setMessage] = useState<{ error: string | null } | null>(null);

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (isSelf || saving || !labels.trim()) return;
    setSaving(true);
    setMessage(null);
    try {
      const result = await assignEditorialSections(userId, labels);
      if (!result.error && result.sections) {
        setSections(result.sections);
        setLabels('');
      }
      setMessage(result);
    } catch {
      setMessage({ error: 'Could not assign sections. Please try again.' });
    } finally {
      setSaving(false);
    }
  }

  const fieldId = `editorial-sections-${userId}`;
  return (
    <form onSubmit={submit} className="space-y-3 border-t border-border pt-3">
      <p className="text-sm text-foreground-muted">Current editorial sections: {sections.join(', ') || 'None'}</p>
      {isSelf ? <p className="text-xs text-foreground-muted">Another eligible editor must assign your editorial sections.</p> : <>
        <FormField label="Add editorial sections" htmlFor={fieldId}>
          <input id={fieldId} className={fieldStyles} value={labels} disabled={saving} required
            maxLength={editorialSectionsInputLimit} aria-describedby={`${fieldId}-hint`}
            onChange={event => setLabels(event.target.value)} />
          <p id={`${fieldId}-hint`} className="mt-1 text-xs text-foreground-muted">Use the article’s exact section label. Separate multiple labels with commas.</p>
        </FormField>
        <Button type="submit" size="sm" disabled={saving || !labels.trim()}>{saving ? 'Assigning…' : 'Assign Sections'}</Button>
      </>}
      {message && <p role={message.error ? 'alert' : 'status'} className="text-sm">{message.error || 'Sections assigned.'}</p>}
    </form>
  );
}
