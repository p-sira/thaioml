'use client'

import { useId, useRef, useState, type FormEvent } from 'react'
import { Plus, X } from 'lucide-react'
import { Button } from '@/components/ui/Button'
import { FormField, fieldStyles } from '@/components/ui/FormField'
import { PROFILE_AFFILIATION_MAX_LENGTH, PROFILE_LIST_LIMITS, type PublicProfile } from '@/lib/user-profile'
import { savePublicProfile, setProfileVisibility } from '../actions/profile'

function ProfileListFields({ name, label, entryLabel, values, hint, type = 'text', maxLength, placeholder }: {
  name: keyof typeof PROFILE_LIST_LIMITS
  label: string
  entryLabel: string
  values: string[]
  hint: string
  type?: 'text' | 'url' | 'email'
  maxLength: number
  placeholder?: string
}) {
  const id = useId()
  const [rows, setRows] = useState(() => (values.length ? values : ['']).map((value, key) => ({ key, value })))
  const nextRow = useRef(rows.length)
  const pendingFocus = useRef<number | null>(null)
  const limit = PROFILE_LIST_LIMITS[name]

  function addRow() {
    const row = nextRow.current++
    pendingFocus.current = row
    setRows(previous => [...previous, { key: row, value: '' }])
  }

  return (
    <fieldset aria-describedby={`${id}-hint`} className="space-y-2">
      <legend className="text-sm font-medium text-foreground">{label}</legend>
      <p id={`${id}-hint`} className="text-xs text-foreground-muted">{hint}</p>
      {rows.map(({ key: row, value }, index) => (
        <div key={row} className="flex items-center gap-2">
          <label htmlFor={`${id}-${row}`} className="sr-only">{entryLabel} {index + 1}</label>
          <input
            id={`${id}-${row}`}
            name={name}
            type={type}
            maxLength={maxLength}
            defaultValue={value}
            placeholder={placeholder}
            className={`${fieldStyles} min-w-0`}
            ref={input => {
              if (input && pendingFocus.current === row) {
                input.focus()
                pendingFocus.current = null
              }
            }}
          />
          {rows.length > 1 && (
            <Button variant="ghost" size="sm" aria-label={`Remove ${entryLabel.toLowerCase()} ${index + 1}`} onClick={() => setRows(previous => previous.filter(entry => entry.key !== row))}>
              <X aria-hidden="true" size={16} />
            </Button>
          )}
        </div>
      ))}
      <Button variant="secondary" size="sm" onClick={addRow} disabled={rows.length >= limit}>
        <Plus aria-hidden="true" size={16} /> Add {entryLabel.toLowerCase()}
      </Button>
    </fieldset>
  )
}

export default function PublicProfileSettings({ profile, isPublic, hasPublishedCredits }: { profile: PublicProfile; isPublic: boolean; hasPublishedCredits: boolean }) {
  const [saving, setSaving] = useState(false)
  const [message, setMessage] = useState<{ error: string | null } | null>(null)
  const [publicVisibility, setPublicVisibility] = useState(isPublic)
  const [changingVisibility, setChangingVisibility] = useState(false)
  const [visibilityError, setVisibilityError] = useState('')

  async function changeVisibility() {
    const next = !publicVisibility
    setChangingVisibility(true)
    setVisibilityError('')
    try {
      const result = await setProfileVisibility(next)
      if (result.error) setVisibilityError(result.error)
      else setPublicVisibility(next)
    } catch {
      setVisibilityError('Could not change profile visibility. Please try again.')
    } finally {
      setChangingVisibility(false)
    }
  }

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const form = new FormData(event.currentTarget)
    const entries = (key: string) => form.getAll(key).map(value => String(value).trim()).filter(Boolean)
    setSaving(true)
    setMessage(null)
    try {
      setMessage(await savePublicProfile({
        bio: String(form.get('bio') ?? ''),
        affiliations: entries('affiliations'),
        links: entries('links'),
        contactEmails: entries('contactEmails'),
      }))
    } catch {
      setMessage({ error: 'Could not save your profile. Please try again.' })
    } finally {
      setSaving(false)
    }
  }

  return (
    <form onSubmit={submit} className="max-w-xl space-y-5 border-t border-border pt-6">
      <div>
        <h3 className="font-semibold text-foreground">Profile details</h3>
        <p className="mt-2 text-sm text-muted-foreground">
          {hasPublishedCredits
            ? 'Your profile is public because you have received credit on a published article.'
            : publicVisibility
              ? 'Your profile is public. You can make it private at any time before receiving published article credit.'
              : 'Your profile is private. You can choose to make it public, and it will become public if you receive credit on a published article.'}
        </p>
        <p className="mt-2 text-sm text-foreground-muted">
          Public profiles display your name, username, photo, editorial roles, verified credentials, and saved optional details, including public contact emails.
        </p>
        {!hasPublishedCredits && (
          <div className="mt-3 space-y-2">
            <Button variant="secondary" onClick={changeVisibility} disabled={changingVisibility || saving}>
              {changingVisibility ? 'Updating…' : publicVisibility ? 'Make profile private' : 'Make profile public'}
            </Button>
            {visibilityError && <p role="alert" className="text-sm text-foreground">{visibilityError}</p>}
          </div>
        )}
      </div>
      <fieldset disabled={saving || changingVisibility} className="space-y-5">
        <FormField label="Bio" htmlFor="profile-bio" hint="Up to 600 characters.">
          <textarea id="profile-bio" name="bio" rows={5} maxLength={600} defaultValue={profile.bio} className={fieldStyles} />
        </FormField>
        <ProfileListFields
          name="affiliations" label="Affiliations" entryLabel="Affiliation" values={profile.affiliations}
          hint={`Up to ${PROFILE_LIST_LIMITS.affiliations} affiliations, ${PROFILE_AFFILIATION_MAX_LENGTH} characters each.`} maxLength={PROFILE_AFFILIATION_MAX_LENGTH}
        />
        <ProfileListFields
          name="links" label="Links" entryLabel="Link" values={profile.links}
          hint={`Up to ${PROFILE_LIST_LIMITS.links} HTTP or HTTPS links.`} type="url" maxLength={240} placeholder="https://"
        />
        <ProfileListFields
          name="contactEmails" label="Public contact emails" entryLabel="Email" values={profile.contactEmails}
          hint={`Up to ${PROFILE_LIST_LIMITS.contactEmails} email addresses you want to publish.`} type="email" maxLength={254}
        />
        <Button type="submit" disabled={saving}>{saving ? 'Saving…' : 'Save profile details'}</Button>
      </fieldset>
      {message && <p role={message.error ? 'alert' : 'status'} className="text-sm text-foreground">{message.error || 'Profile saved.'}</p>}
    </form>
  )
}
