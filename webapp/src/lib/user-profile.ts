import { z } from 'zod'
import { isUnrestrictedEditor } from './editorial-access'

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

export const publicProfileSchema = z.strictObject({
  bio: text(600),
  affiliations: entries(4, text(100).min(1)),
  links: entries(4, website),
  contactEmail: z.union([z.literal(''), z.email().max(254)]),
})

export const credentialsSchema = z.strictObject({
  verifiedMD: z.boolean(),
  specialties: entries(4, text(100).min(1)),
}).refine(value => value.verifiedMD || value.specialties.length === 0, {
  message: 'Verify the medical degree before assigning board-certified specialties.',
})

export type PublicProfile = z.infer<typeof publicProfileSchema>
export type ProfileCredentials = z.infer<typeof credentialsSchema>

export function canVerifyMedicalCredentials(roles: string[]): boolean {
  return isUnrestrictedEditor(roles)
}

export function readPublicProfile(metadata: Record<string, unknown>): PublicProfile {
  const parsed = publicProfileSchema.safeParse(metadata.thaiomlProfile)
  return parsed.success ? parsed.data : { bio: '', affiliations: [], links: [], contactEmail: '' }
}

export function readProfileCredentials(metadata: Record<string, unknown>): ProfileCredentials {
  const parsed = credentialsSchema.safeParse(metadata.thaiomlCredentials)
  return parsed.success ? parsed.data : { verifiedMD: false, specialties: [] }
}
