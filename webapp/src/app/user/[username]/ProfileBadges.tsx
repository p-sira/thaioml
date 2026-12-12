import { Stethoscope } from 'lucide-react'
import type { ProfileCredentials } from '@/lib/user-profile'
import { editorTitles } from '@/lib/editorial-access'

export default function ProfileBadges({ credentials, isAdmin, roles = [] }: { credentials: ProfileCredentials; isAdmin: boolean; roles?: string[] }) {
  const editorialBadges = editorTitles.filter(([role]) => roles.includes(role))
  if (!credentials.verifiedMD && !isAdmin && !editorialBadges.length) return null

  return (
    <ul aria-label="Verified credentials and roles" className="flex min-w-0 flex-wrap gap-x-3 gap-y-1 text-sm font-medium text-foreground-muted">
      {credentials.verifiedMD && (
        <li className="flex items-center gap-1.5 text-accent">
          <Stethoscope size={15} className="shrink-0" aria-hidden="true" />
          <span>{credentials.specialties.length > 0 ? 'Board-certified specialist' : 'Verified MD'}</span>
        </li>
      )}
      {isAdmin && <li>ThaiOML admin</li>}
      {editorialBadges.map(([role, label]) => <li key={role}>{label}</li>)}
    </ul>
  )
}
