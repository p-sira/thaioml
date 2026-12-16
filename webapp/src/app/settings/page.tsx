import UserSettingsClient from './UserSettingsClient'
import { requireUser } from '@/lib/auth'
import { readPublicProfile } from '@/lib/user-profile'
import { isPublicProfile, publishedContributionCount } from '@/lib/profile-visibility'

export default async function SettingsPage() {
  const user = await requireUser('/settings')

  const currentTheme = typeof user.publicMetadata?.theme === 'string' ? user.publicMetadata.theme : 'leuko'

  return (
    <div className="px-4 py-8 sm:px-6">
      <div className="flex justify-center">
        <UserSettingsClient
          currentTheme={currentTheme}
          profileHref={`/user/${encodeURIComponent(user.id)}`}
          profile={readPublicProfile(user.privateMetadata)}
          isPublicProfile={isPublicProfile(user)}
          hasPublishedCredits={publishedContributionCount(user.id) > 0}
        />
      </div>
    </div>
  )
}
