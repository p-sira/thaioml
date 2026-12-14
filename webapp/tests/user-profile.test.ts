import { auth, clerkClient, currentUser } from '@clerk/nextjs/server'
import { savePublicProfile, saveProfileCredentials, setProfileVisibility } from '@/app/actions/profile'
import { readPublicProfile, readProfileCredentials } from '@/lib/user-profile'

jest.mock('@clerk/nextjs/server', () => ({ auth: jest.fn(), clerkClient: jest.fn(), currentUser: jest.fn() }))
jest.mock('next/cache', () => ({ revalidatePath: jest.fn() }))
jest.mock('@/lib/auth', () => ({ getUserRoles: (user: { publicMetadata: { roles: string[] } }) => user.publicMetadata.roles }))
jest.mock('server-only', () => ({}), { virtual: true })
jest.mock('../.source/contributions.json', () => ({ user_contributor: 1 }))

const profile = { bio: 'Researcher', affiliations: ['University'], links: ['https://example.org'], contactEmails: [] }
const credentials = { verifiedMD: true, specialties: ['Cardiology', 'Internal medicine'] }
const updateUserMetadata = jest.fn().mockResolvedValue({ id: 'user_target', username: 'target' })

beforeEach(() => {
  jest.clearAllMocks()
  jest.mocked(auth).mockResolvedValue({ userId: 'user_owner' } as Awaited<ReturnType<typeof auth>>)
  jest.mocked(clerkClient).mockResolvedValue({ users: { updateUserMetadata } } as unknown as Awaited<ReturnType<typeof clerkClient>>)
  jest.mocked(currentUser).mockResolvedValue({ id: 'user_admin', publicMetadata: { roles: ['admin'] } } as unknown as NonNullable<Awaited<ReturnType<typeof currentUser>>>)
})

test('public profile update is restricted to the session owner and profile metadata', async () => {
  expect(await savePublicProfile(profile)).toEqual({ error: null })
  expect(updateUserMetadata).toHaveBeenCalledWith('user_owner', { privateMetadata: { thaiomlProfile: { ...profile, contactEmail: null } } })
  updateUserMetadata.mockClear()
  for (const invalid of [{ ...profile, verifiedMD: true }, { ...profile, roles: ['admin'] }, { ...profile, userId: 'user_target' }, { ...profile, links: ['javascript:alert(1)'] }, { ...profile, links: ['https://user:password@example.org'] }]) {
    expect((await savePublicProfile(invalid)).error).toBeTruthy()
  }
  expect(updateUserMetadata).not.toHaveBeenCalled()
  jest.mocked(auth).mockResolvedValue({ userId: null } as Awaited<ReturnType<typeof auth>>)
  expect((await savePublicProfile(profile)).error).toBeTruthy()
  expect(updateUserMetadata).not.toHaveBeenCalled()
})

test('medical credential assignment requires division editor or higher, a different account, and a valid degree', async () => {
  expect((await saveProfileCredentials('user_admin', credentials)).error).toBeTruthy()
  expect((await saveProfileCredentials('user_target', { verifiedMD: false, specialties: ['Cardiology'] })).error).toBeTruthy()
  expect((await saveProfileCredentials('user_target', { ...credentials, roles: ['admin'] })).error).toBeTruthy()
  expect(updateUserMetadata).not.toHaveBeenCalled()
  expect(await saveProfileCredentials('user_target', credentials)).toEqual({ error: null })
  expect(updateUserMetadata).toHaveBeenCalledWith('user_target', { privateMetadata: { thaiomlCredentials: credentials } })
  expect(await saveProfileCredentials('user_target', { verifiedMD: false, specialties: [] })).toEqual({ error: null })
  jest.mocked(currentUser).mockResolvedValue({ id: 'user_editor', publicMetadata: { roles: ['division_editor'] } } as unknown as NonNullable<Awaited<ReturnType<typeof currentUser>>>)
  expect(await saveProfileCredentials('user_target', credentials)).toEqual({ error: null })
  expect(await saveProfileCredentials('user_target', { verifiedMD: true, specialties: [] })).toEqual({ error: null })
  expect(updateUserMetadata).toHaveBeenLastCalledWith('user_target', { privateMetadata: { thaiomlCredentials: { verifiedMD: true, specialties: [] } } })
  updateUserMetadata.mockClear()
  expect((await saveProfileCredentials('user_editor', credentials)).error).toBeTruthy()
  jest.mocked(currentUser).mockResolvedValue({ id: 'user_reviewer', publicMetadata: { roles: ['section_editor', 'reviewer'] } } as unknown as NonNullable<Awaited<ReturnType<typeof currentUser>>>)
  expect((await saveProfileCredentials('user_target', credentials)).error).toBeTruthy()
  jest.mocked(currentUser).mockResolvedValue(null)
  expect((await saveProfileCredentials('user_target', credentials)).error).toBeTruthy()
  expect(updateUserMetadata).not.toHaveBeenCalled()
})

test('only the authenticated owner can change voluntary visibility with an explicit boolean', async () => {
  expect(await setProfileVisibility(true)).toEqual({ error: null })
  expect(updateUserMetadata).toHaveBeenLastCalledWith('user_owner', { privateMetadata: { thaiomlProfilePublic: true } })
  expect(await setProfileVisibility(false)).toEqual({ error: null })
  expect(updateUserMetadata).toHaveBeenLastCalledWith('user_owner', { privateMetadata: { thaiomlProfilePublic: false } })
  updateUserMetadata.mockClear()
  expect((await setProfileVisibility('true')).error).toBeTruthy()
  expect((await setProfileVisibility({ userId: 'user_target', isPublic: true })).error).toBeTruthy()
  jest.mocked(auth).mockResolvedValue({ userId: 'user_contributor' } as Awaited<ReturnType<typeof auth>>)
  expect((await setProfileVisibility(false)).error).toBeTruthy()
  jest.mocked(auth).mockResolvedValue({ userId: null } as Awaited<ReturnType<typeof auth>>)
  expect((await setProfileVisibility(true)).error).toBeTruthy()
  expect(updateUserMetadata).not.toHaveBeenCalled()
})

test('only validated metadata is rendered and optional fields default to empty', () => {
  expect(readPublicProfile({ email: 'private@example.org' }).contactEmails).toEqual([])
  expect(readPublicProfile({ thaiomlProfile: profile })).toEqual(profile)
  expect(readPublicProfile({ thaiomlProfile: { ...profile, links: ['data:text/html,x'] } }).links).toEqual([])
  expect(readProfileCredentials({ thaiomlProfile: { verifiedMD: true } }).verifiedMD).toBe(false)
  expect(readProfileCredentials({ thaiomlCredentials: credentials })).toEqual(credentials)
  expect(readProfileCredentials({ thaiomlCredentials: { verifiedMD: false, specialties: ['Cardiology'] } }).specialties).toEqual([])
})

test('reads an existing contact email and gives the saved email list precedence', () => {
  const legacy = { bio: profile.bio, affiliations: profile.affiliations, links: profile.links, contactEmail: 'public@example.org' }
  expect(readPublicProfile({ thaiomlProfile: legacy })).toEqual({ ...profile, contactEmails: ['public@example.org'] })
  expect(readPublicProfile({ thaiomlProfile: { ...legacy, contactEmails: [] } })).toEqual(profile)
})

test('enforces profile list limits and validates each public email on the server', async () => {
  const contactEmails = ['first@example.org', 'second@example.org']
  expect(await savePublicProfile({ ...profile, contactEmails })).toEqual({ error: null })
  expect(updateUserMetadata).toHaveBeenLastCalledWith('user_owner', {
    privateMetadata: { thaiomlProfile: { ...profile, contactEmails, contactEmail: null } },
  })
  updateUserMetadata.mockClear()
  for (const changes of [
    { contactEmails: [...contactEmails, 'third@example.org'] },
    { contactEmails: ['invalid email'] },
    { affiliations: ['A', 'B', 'C', 'D', 'E'] },
    { links: Array.from({ length: 5 }, (_, index) => `https://example.org/${index}`) },
  ]) {
    expect((await savePublicProfile({ ...profile, ...changes })).error).toBeTruthy()
  }
  expect(updateUserMetadata).not.toHaveBeenCalled()
})
