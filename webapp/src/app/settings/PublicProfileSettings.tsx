'use client'

import { useState, type FormEvent } from 'react'
import { Button } from '@/components/ui/Button'
import { FormField, fieldStyles } from '@/components/ui/FormField'
import type { PublicProfile } from '@/lib/user-profile'
import { savePublicProfile } from '../actions/profile'

export default function PublicProfileSettings({ profile }: { profile: PublicProfile }) {
  const [saving, setSaving] = useState(false)
  const [message, setMessage] = useState<{ error: string | null } | null>(null)

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const form = new FormData(event.currentTarget)
    const lines = (key: string) => String(form.get(key) ?? '').split('\n').map(line => line.trim()).filter(Boolean)
    setSaving(true)
    setMessage(null)
    try {
      setMessage(await savePublicProfile({
        bio: String(form.get('bio') ?? ''),
        affiliations: lines('affiliations'),
        links: lines('links'),
        contactEmail: String(form.get('contactEmail') ?? '').trim(),
      }))
    } catch {
      setMessage({ error: 'Could not save your profile. Please try again.' })
    } finally {
      setSaving(false)
    }
  }

  return (
    <form onSubmit={submit} className="p-6 max-w-xl space-y-5">
      <div>
        <h2 className="text-xl font-bold text-foreground">Public Profile</h2>
        <p className="mt-2 text-sm text-muted-foreground">All fields are optional and visible to anyone visiting your profile. Your account email is kept separate.</p>
      </div>
      <fieldset disabled={saving} className="space-y-5">
        <FormField label="Bio" htmlFor="profile-bio" hint="Up to 600 characters.">
          <textarea id="profile-bio" name="bio" rows={5} maxLength={600} defaultValue={profile.bio} className={fieldStyles} />
        </FormField>
        <FormField label="Affiliations" htmlFor="profile-affiliations" hint="One per line, up to four (100 characters each).">
          <textarea id="profile-affiliations" name="affiliations" rows={4} defaultValue={profile.affiliations.join('\n')} className={fieldStyles} />
        </FormField>
        <FormField label="Links" htmlFor="profile-links" hint="One HTTP or HTTPS URL per line, up to four (240 characters each).">
          <textarea id="profile-links" name="links" rows={4} defaultValue={profile.links.join('\n')} placeholder="https://" className={fieldStyles} />
        </FormField>
        <FormField label="Public contact email" htmlFor="profile-contact" hint="Only enter an address you want to publish.">
          <input id="profile-contact" name="contactEmail" type="email" maxLength={254} defaultValue={profile.contactEmail} className={fieldStyles} />
        </FormField>
        <Button type="submit" disabled={saving}>{saving ? 'Saving…' : 'Save Profile'}</Button>
      </fieldset>
      {message && <p role={message.error ? 'alert' : 'status'} className="text-sm text-foreground">{message.error || 'Profile saved.'}</p>}
    </form>
  )
}
