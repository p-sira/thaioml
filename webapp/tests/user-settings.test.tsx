import '@testing-library/jest-dom'
import type { ReactNode } from 'react'
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { savePublicProfile, setProfileVisibility } from '@/app/actions/profile'
import UserSettingsClient from '@/app/settings/UserSettingsClient'

jest.mock('@clerk/nextjs', () => ({
  ClerkLoaded: ({ children }: { children: ReactNode }) => <>{children}</>,
  ClerkLoading: () => null,
  ClerkFailed: () => null,
  ClerkDegraded: () => null,
}))

jest.mock('@clerk/ui/experimental', () => {
  const wrapper = ({ children }: { children: ReactNode }) => <>{children}</>
  const sections = {
    Profile: 'Profile photo and name',
    Username: 'Username',
    Email: 'Email addresses',
    ConnectedAccounts: 'Connected accounts',
    Phone: 'Phone numbers',
    EnterpriseAccounts: 'Enterprise accounts',
    Web3: 'Web3 wallets',
    Password: 'Password',
    Passkeys: 'Passkeys',
    Mfa: 'Multifactor authentication',
    ActiveDevices: 'Active devices',
    Delete: 'Delete account',
  }
  return {
    UserProfileProvider: wrapper,
    UserProfileAccountPanel: wrapper,
    UserProfileSecurityPanel: wrapper,
    ...Object.fromEntries(Object.entries(sections).map(([key, label]) => [
      `UserProfile${key}Section`, () => <h3>{label}</h3>,
    ])),
  }
})

jest.mock('@/app/actions/profile', () => ({ savePublicProfile: jest.fn(), setProfileVisibility: jest.fn() }))
jest.mock('@/app/settings/ThemeSettings', () => function DisplaySettings() { return <h2>Display settings</h2> })
jest.mock('@/app/settings/PrivacySettings', () => function PrivacySettings() { return <h2>Privacy settings</h2> })

const profile = { bio: 'Medical educator', contactEmails: [], links: [], affiliations: [] }
const profileHref = '/user/user_reader'

beforeEach(() => {
  window.history.replaceState(null, '', '/settings')
})

function navigate(hash: string) {
  window.history.pushState(null, '', hash)
  fireEvent(window, new HashChangeEvent('hashchange'))
}

it('puts Clerk identity fields beside public details and sign-in methods under Security', () => {
  render(<UserSettingsClient currentTheme="leuko" profileHref={profileHref} profile={profile} isPublicProfile={false} hasPublishedCredits={false} />)
  const settingsNav = within(screen.getByRole('navigation', { name: 'Settings' }))
  expect(settingsNav.getByRole('link', { name: 'Profile' })).toHaveAttribute('aria-current', 'page')
  expect(screen.getByRole('heading', { name: 'Profile photo and name' })).toBeVisible()
  expect(screen.getByRole('heading', { name: 'Username' })).toBeVisible()
  expect(screen.getByLabelText('Bio')).toHaveValue('Medical educator')
  expect(screen.getByRole('link', { name: 'View your profile' })).toHaveAttribute('href', profileHref)
  expect(screen.getByText(/Your profile is private/)).toBeVisible()
  expect(screen.queryByRole('heading', { name: 'Email addresses' })).not.toBeInTheDocument()

  navigate('#/security')
  expect(settingsNav.getByRole('link', { name: 'Security' })).toHaveAttribute('aria-current', 'page')
  expect(screen.getByRole('heading', { name: 'Email addresses' })).toBeVisible()
  expect(screen.getByRole('heading', { name: 'Connected accounts' })).toBeVisible()
  expect(screen.getByRole('heading', { name: 'Multifactor authentication' })).toBeVisible()
  expect(screen.queryByLabelText('Bio')).not.toBeInTheDocument()
})

it('opens existing settings deep links and still accepts the previous public profile link', () => {
  window.history.replaceState(null, '', '/settings#/theme-settings')
  render(<UserSettingsClient currentTheme="leuko" profileHref={profileHref} profile={profile} isPublicProfile={false} hasPublishedCredits={false} />)
  expect(screen.getByRole('heading', { name: 'Display settings' })).toBeVisible()

  navigate('#/privacy-settings')
  expect(screen.getByRole('heading', { name: 'Privacy settings' })).toBeVisible()

  navigate('#/public-profile')
  expect(screen.getByLabelText('Bio')).toHaveValue('Medical educator')
})

it('adds and removes individual entries, enforces the limits, and omits empty fields on save', async () => {
  jest.mocked(savePublicProfile).mockResolvedValueOnce({ error: null })
  render(<UserSettingsClient currentTheme="leuko" profileHref={profileHref} profile={profile} isPublicProfile hasPublishedCredits />)
  expect(screen.getByRole('link', { name: 'View your profile' })).toHaveAttribute('href', profileHref)
  expect(screen.getByText(/Your profile is public/)).toBeVisible()
  expect(screen.queryByRole('button', { name: 'Make profile private' })).not.toBeInTheDocument()

  for (const [label, limit] of [['Affiliation', 4], ['Link', 4], ['Email', 2]] as const) {
    const add = screen.getByRole('button', { name: `Add ${label.toLowerCase()}` })
    expect(screen.queryByRole('textbox', { name: `${label} 2` })).not.toBeInTheDocument()
    for (let index = 2; index <= limit; index++) {
      fireEvent.click(add)
      expect(screen.getByRole('textbox', { name: `${label} ${index}` })).toHaveFocus()
    }
    expect(add).toBeDisabled()
  }

  fireEvent.change(screen.getByRole('textbox', { name: 'Affiliation 2' }), { target: { value: ' University ' } })
  fireEvent.click(screen.getByRole('button', { name: 'Remove affiliation 1' }))
  expect(screen.getByRole('textbox', { name: 'Affiliation 1' })).toHaveValue(' University ')
  expect(screen.getByRole('button', { name: 'Add affiliation' })).toBeEnabled()
  fireEvent.change(screen.getByRole('textbox', { name: 'Link 1' }), { target: { value: 'https://example.org' } })
  fireEvent.change(screen.getByRole('textbox', { name: 'Email 1' }), { target: { value: 'first@example.org' } })
  fireEvent.change(screen.getByRole('textbox', { name: 'Email 2' }), { target: { value: 'second@example.org' } })
  fireEvent.click(screen.getByRole('button', { name: 'Save profile details' }))

  await waitFor(() => expect(savePublicProfile).toHaveBeenCalledWith({
    bio: profile.bio,
    affiliations: ['University'],
    links: ['https://example.org'],
    contactEmails: ['first@example.org', 'second@example.org'],
  }))
  expect(await screen.findByText('Profile saved.')).toBeVisible()
})

it('allows changing visibility independently of saving profile details', async () => {
  jest.mocked(setProfileVisibility).mockResolvedValue({ error: null })
  render(<UserSettingsClient currentTheme="leuko" profileHref={profileHref} profile={profile} isPublicProfile={false} hasPublishedCredits={false} />)
  fireEvent.click(screen.getByRole('button', { name: 'Make profile public' }))
  expect(await screen.findByRole('button', { name: 'Make profile private' })).toBeVisible()
  expect(setProfileVisibility).toHaveBeenLastCalledWith(true)
  fireEvent.click(screen.getByRole('button', { name: 'Make profile private' }))
  expect(await screen.findByRole('button', { name: 'Make profile public' })).toBeVisible()
  expect(setProfileVisibility).toHaveBeenLastCalledWith(false)
})
