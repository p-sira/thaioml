'use server'

import { auth, clerkClient, currentUser } from '@clerk/nextjs/server'
import { revalidatePath } from 'next/cache'
import { getUserRoles } from '@/lib/auth'
import { canManageEditorialUsers } from '@/lib/editorial-roles'
import { credentialsSchema, profileIdentifier, publicProfileSchema } from '@/lib/user-profile'
import { publishedContributionCount } from '@/lib/profile-visibility'

function refreshProfile(user: { id: string; username: string | null }) {
  revalidatePath(`/user/${encodeURIComponent(user.id)}`)
  const identifier = profileIdentifier(user)
  if (identifier !== user.id) revalidatePath(`/user/${encodeURIComponent(identifier)}`)
}

export async function savePublicProfile(input: unknown) {
  const { userId } = await auth()
  if (!userId) return { error: 'Sign in to edit your profile.' }

  const parsed = publicProfileSchema.safeParse(input)
  if (!parsed.success) return { error: parsed.error.issues[0].message }

  const client = await clerkClient()
  const user = await client.users.updateUserMetadata(userId, {
    privateMetadata: { thaiomlProfile: { ...parsed.data, contactEmail: null } },
  })
  refreshProfile(user)
  revalidatePath('/settings')
  return { error: null }
}

export async function setProfileVisibility(isPublic: unknown) {
  const { userId } = await auth()
  if (!userId) return { error: 'Sign in to edit your profile.' }
  if (typeof isPublic !== 'boolean') return { error: 'Invalid profile visibility.' }
  if (publishedContributionCount(userId) > 0) return { error: 'Profiles with published article credits remain public for attribution.' }

  const client = await clerkClient()
  const user = await client.users.updateUserMetadata(userId, {
    privateMetadata: { thaiomlProfilePublic: isPublic },
  })
  refreshProfile(user)
  revalidatePath('/settings')
  return { error: null }
}

export async function saveProfileCredentials(targetUserId: string, input: unknown) {
  const actor = await currentUser()
  if (!actor || !canManageEditorialUsers(getUserRoles(actor))) return { error: 'Division editor or higher access is required.' }
  if (typeof targetUserId !== 'string' || !/^user_[a-zA-Z0-9]{1,100}$/.test(targetUserId)) return { error: 'Invalid user ID.' }
  if (actor.id === targetUserId) return { error: 'Another eligible editor must verify your credentials.' }

  const parsed = credentialsSchema.safeParse(input)
  if (!parsed.success) return { error: parsed.error.issues[0].message }

  const client = await clerkClient()
  const user = await client.users.updateUserMetadata(targetUserId, {
    privateMetadata: { thaiomlCredentials: parsed.data },
  })
  refreshProfile(user)
  return { error: null }
}
