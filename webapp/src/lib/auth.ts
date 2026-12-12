import 'server-only'

import { currentUser, type User } from '@clerk/nextjs/server'
import { redirect } from 'next/navigation'
import { editorialRoleFlags, rolesFromMetadata } from '@/lib/editorial-access'

export const CLERK_ENABLED = process.env.NEXT_PUBLIC_CLERK_ENABLED !== 'false'

function signInUrl(returnTo?: string) {
  return returnTo ? `/sign-in?redirect_url=${encodeURIComponent(returnTo)}` : '/sign-in'
}

export async function requireUser(returnTo?: string): Promise<User> {
  if (!CLERK_ENABLED) redirect(signInUrl(returnTo))

  let user: User | null = null
  try {
    user = await currentUser()
  } catch {
    redirect(signInUrl(returnTo))
  }

  if (!user) redirect(signInUrl(returnTo))
  return user
}

export function getUserRoles(user: User) {
  return rolesFromMetadata(user.publicMetadata)
}

export function getEditorialPermissions(user: User) {
  const flags = editorialRoleFlags(getUserRoles(user))
  return flags && { user, ...flags }
}

export async function requireEditorialUser(returnTo = '/studio') {
  const permissions = getEditorialPermissions(await requireUser(returnTo))
  if (!permissions) redirect('/studio')
  return permissions
}
