import { BadgeCheck, ShieldCheck, Stethoscope } from 'lucide-react'
import type { ProfileCredentials } from '@/lib/user-profile'
import { editorTitles } from '@/lib/editorial-access'
import { editorialRoleLabel } from '@/lib/editorial-roles'

const authorityBadge = 'flex min-w-0 items-center gap-1.5 rounded-md border border-border px-2 py-0.5 text-foreground'
const editorialBadgeOrder = [...editorTitles.map(([role]) => role), 'editor', 'reviewer', 'student_reviewer', 'author']

export default function ProfileBadges({ credentials, isAdmin, roles = [] }: { credentials: ProfileCredentials; isAdmin: boolean; roles?: string[] }) {
  const editorialRole = editorialBadgeOrder.find(role => roles.includes(role))
  if (!credentials.verifiedMD && !isAdmin && !editorialRole) return null

  return (
    <div className="mt-2 min-w-0 space-y-2 text-sm font-medium">
      {(isAdmin || editorialRole) && (
        <ul aria-label="Profile roles" className="flex min-w-0 flex-wrap items-center gap-x-2 gap-y-1.5">
          {isAdmin && (
            <li className={authorityBadge}>
              <ShieldCheck size={14} className="shrink-0" aria-hidden="true" />
              <span>ThaiOML admin</span>
            </li>
          )}
          {editorialRole && (
            <li className={authorityBadge}>
              <BadgeCheck size={14} className="shrink-0" aria-hidden="true" />
              <span>{editorialRoleLabel(editorialRole)}</span>
            </li>
          )}
        </ul>
      )}
      {credentials.verifiedMD && (
        <p className="flex items-center gap-1.5 text-accent">
          <Stethoscope size={15} className="shrink-0" aria-hidden="true" />
          <span>{credentials.specialties.length > 0 ? 'Board-certified specialist' : 'Verified MD'}</span>
        </p>
      )}
    </div>
  )
}
