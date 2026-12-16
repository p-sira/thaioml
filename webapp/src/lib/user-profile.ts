import { z } from 'zod'
import { editorialUserId } from './editorial-access'

export const profileUsername = /^(?!\.{1,2}$)[A-Za-z0-9_.-]{1,100}$/

export function profileIdentifier(user: { id: string; username: string | null }): string {
  // Reserve Clerk ID-shaped identifiers for stable account references.
  return user.username && profileUsername.test(user.username) && !editorialUserId.test(user.username)
    ? user.username : user.id
}

const text = (max: number) => z.string().trim().max(max)
const entries = (max: number, item: z.ZodType<string>) => z.array(item).max(max).transform(values => [...new Set(values)])

const website = text(240).refine(value => {
  try {
    const url = new URL(value)
    return ['https:', 'http:'].includes(url.protocol) && !url.username && !url.password && !/[\s\u0000-\u001f\u007f]/.test(value)
  } catch {
    return false
  }
}, 'Links must be valid HTTP or HTTPS URLs without embedded credentials.')

export const PROFILE_LIST_LIMITS = { affiliations: 4, links: 4, contactEmails: 2 } as const
export const PROFILE_AFFILIATION_MAX_LENGTH = 250

export const publicProfileSchema = z.strictObject({
  bio: text(600),
  affiliations: entries(PROFILE_LIST_LIMITS.affiliations, text(PROFILE_AFFILIATION_MAX_LENGTH).min(1)),
  links: entries(PROFILE_LIST_LIMITS.links, website),
  contactEmails: entries(PROFILE_LIST_LIMITS.contactEmails, z.string().trim().pipe(z.email().max(254))),
})

export const credentialsSchema = z.strictObject({
  verifiedMD: z.boolean(),
  specialties: entries(4, text(100).min(1)),
}).refine(value => value.verifiedMD || value.specialties.length === 0, {
  message: 'Verify the medical degree before assigning board-certified specialties.',
})

export type PublicProfile = z.infer<typeof publicProfileSchema>
export type ProfileCredentials = z.infer<typeof credentialsSchema>

export function reviewQualificationLabel(value: unknown): string | undefined {
  const credential = credentialsSchema.safeParse(value)
  if (!credential.success || !credential.data.verifiedMD) return
  const { specialties } = credential.data
  return specialties.length ? `Board-certified in ${specialties.join(', ')}` : 'Verified MD'
}

export function readPublicProfile(metadata: Record<string, unknown>): PublicProfile {
  let profile = metadata.thaiomlProfile
  if (profile && typeof profile === 'object' && 'contactEmail' in profile) {
    const { contactEmail, ...fields } = profile
    profile = {
      contactEmails: contactEmail ? [contactEmail] : [],
      ...fields,
    }
  }
  const parsed = publicProfileSchema.safeParse(profile)
  return parsed.success ? parsed.data : { bio: '', affiliations: [], links: [], contactEmails: [] }
}

export function readProfileCredentials(metadata: Record<string, unknown>): ProfileCredentials {
  const parsed = credentialsSchema.safeParse(metadata.thaiomlCredentials)
  return parsed.success ? parsed.data : { verifiedMD: false, specialties: [] }
}
