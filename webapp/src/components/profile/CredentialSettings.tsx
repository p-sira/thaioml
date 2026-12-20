'use client'

import { needsReload, reloadMessage } from '@/lib/studio-version';
import { useId, useState, type FormEvent } from 'react'
import { Button } from '@/components/ui/Button'
import { FormField, fieldStyles } from '@/components/ui/FormField'
import type { ProfileCredentials } from '@/lib/user-profile'
import { saveProfileCredentials } from '@/app/actions/profile'

export default function CredentialSettings({ userId, credentials }: { userId: string; credentials: ProfileCredentials }) {
  const specialtiesId = useId()
  const [qualification, setQualification] = useState<'none' | 'md' | 'specialist'>(credentials.specialties.length > 0 ? 'specialist' : credentials.verifiedMD ? 'md' : 'none')
  const [specialties, setSpecialties] = useState(credentials.specialties.join('\n'))
  const [saving, setSaving] = useState(false)
  const [message, setMessage] = useState<{ error: string | null } | null>(null)

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const verifiedSpecialties = qualification === 'specialist' ? specialties.split('\n').map(value => value.trim()).filter(Boolean) : []
    if (qualification === 'specialist' && verifiedSpecialties.length === 0) {
      setMessage({ error: 'Enter at least one verified specialty.' })
      return
    }
    setSaving(true)
    setMessage(null)
    try {
      const result = await saveProfileCredentials(userId, {
        verifiedMD: qualification !== 'none',
        specialties: verifiedSpecialties,
      })
      if (!result.error && qualification !== 'specialist') setSpecialties('')
      setMessage(result)
    } catch (error) {
      setMessage({ error: needsReload(error) ? reloadMessage : 'Could not save credentials. Please try again.' })
    } finally {
      setSaving(false)
    }
  }

  return (
    <details className="rounded-xl border border-border bg-background p-5">
      <summary className="cursor-pointer text-sm font-semibold text-foreground-strong">Medical verification</summary>
      <form onSubmit={submit} className="mt-4 space-y-4 max-w-xl">
        <p className="text-sm text-foreground-muted leading-relaxed">Verify the medical degree and any applicable board certification before saving credentials.</p>
        <fieldset disabled={saving} className="space-y-4">
          <fieldset className="space-y-2">
            <legend className="mb-2 text-sm font-medium">Verified medical qualification</legend>
            {([['none', 'None'], ['md', 'Verified MD'], ['specialist', 'Board-certified specialist']] as const).map(([value, label]) => (
              <label key={value} className="flex items-center gap-2 text-sm">
                <input type="radio" name="medical-qualification" checked={qualification === value} onChange={() => setQualification(value)} /> {label}
              </label>
            ))}
          </fieldset>
          {qualification === 'specialist' && <FormField label="Board-certified specialties" htmlFor={specialtiesId} hint="One verified specialty per line, up to four (100 characters each).">
            <textarea id={specialtiesId} rows={4} value={specialties} onChange={event => setSpecialties(event.target.value)} required className={fieldStyles} />
          </FormField>}
          <Button type="submit" disabled={saving}>{saving ? 'Saving…' : 'Save Credentials'}</Button>
        </fieldset>
        {message && <p role={message.error ? 'alert' : 'status'} className="text-sm text-foreground">{message.error || 'Credentials saved.'}</p>}
      </form>
    </details>
  )
}
