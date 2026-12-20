'use client';

import { needsReload, reloadMessage } from '@/lib/studio-version';
import { useState, type FormEvent } from 'react';
import { Button } from '@/components/ui/Button';
import { assignEditorialRoles } from '@/app/actions/editorial-roles';
import { editorialRoleLabel, type AssignableEditorialRole, type assignableEditorialRoles } from '@/lib/editorial-roles';

export default function RoleAssignment({ userId, initialRoles, roleOptions }: {
  userId: string;
  initialRoles: string[];
  roleOptions: ReadonlyArray<typeof assignableEditorialRoles[number]>;
}) {
  const [roles, setRoles] = useState(initialRoles);
  const [selected, setSelected] = useState<AssignableEditorialRole[]>([]);
  const [saving, setSaving] = useState(false);
  const [message, setMessage] = useState<{ error: string | null } | null>(null);

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!selected.length || saving) return;
    setSaving(true);
    setMessage(null);
    try {
      const result = await assignEditorialRoles(userId, selected);
      if (!result.error && result.roles) {
        setRoles(result.roles);
        setSelected([]);
      }
      setMessage(result);
    } catch (error) {
      setMessage({ error: needsReload(error) ? reloadMessage : 'Could not assign roles. Please try again.' });
    } finally {
      setSaving(false);
    }
  }

  return (
    <form onSubmit={submit} className="space-y-3">
      <p className="text-sm text-foreground-muted">Current roles: {roles.map(editorialRoleLabel).join(', ') || 'None'}</p>
      <fieldset disabled={saving} className="flex flex-wrap gap-x-5 gap-y-2">
        <legend className="mb-2 text-sm font-medium">Editorial roles</legend>
        {roleOptions.map(([role, label]) => {
          const assigned = roles.includes(role);
          return <label key={role} className="flex items-center gap-2 text-sm">
            <input type="checkbox" checked={assigned || selected.includes(role)} disabled={assigned}
              onChange={event => setSelected(previous => event.target.checked ? [...previous, role] : previous.filter(value => value !== role))} />
            {label}{assigned && <span className="text-xs text-foreground-muted">(assigned)</span>}
          </label>;
        })}
      </fieldset>
      <Button type="submit" size="sm" disabled={saving || !selected.length}>{saving ? 'Assigning…' : 'Assign Roles'}</Button>
      {message && <p role={message.error ? 'alert' : 'status'} className="text-sm">{message.error || 'Roles assigned.'}</p>}
    </form>
  );
}
