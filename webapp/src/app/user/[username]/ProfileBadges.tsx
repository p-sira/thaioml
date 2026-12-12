import { BadgeCheck, ShieldCheck, Stethoscope } from 'lucide-react'
import type { ProfileCredentials } from '@/lib/user-profile'
import { editorTitles } from '@/lib/editorial-access'
import { assignableEditorialRoles } from '@/lib/editorial-roles'

const authorityBadge = 'flex min-w-0 items-center gap-1.5 rounded-md border border-border px-2 py-0.5 text-foreground'

export default function ProfileBadges({ credentials, isAdmin, roles = [] }: { credentials: ProfileCredentials; isAdmin: boolean; roles?: string[] }) {
  const editorialBadges = editorTitles.filter(([role]) => roles.includes(role))
  const otherRoles = assignableEditorialRoles.filter(([role]) => roles.includes(role))
  if (!credentials.verifiedMD && !isAdmin && !editorialBadges.length && !otherRoles.length) return null

  return (
    <ul aria-label="Verified credentials and roles" className="mt-2 flex min-w-0 flex-wrap items-center gap-x-2 gap-y-1.5 text-sm font-medium text-foreground-muted">
      {credentials.verifiedMD && (
        <li className="flex items-center gap-1.5 text-accent">
          <Stethoscope size={15} className="shrink-0" aria-hidden="true" />
          <span>{credentials.specialties.length > 0 ? 'Board-certified specialist' : 'Verified MD'}</span>
        </li>
      )}
      {isAdmin && (
        <li className={authorityBadge}>
          <ShieldCheck size={14} className="shrink-0" aria-hidden="true" />
          <span>ThaiOML admin</span>
        </li>
      )}
      {editorialBadges.map(([role, label]) => role === 'section_editor' ? (
        <li key={role}>{label}</li>
      ) : (
        <li key={role} className={authorityBadge}>
          <BadgeCheck size={14} className="shrink-0" aria-hidden="true" />
          <span>{label}</span>
        </li>
      ))}
      {otherRoles.map(([role, label]) => <li key={role}>{label}</li>)}
    </ul>
  )
}
