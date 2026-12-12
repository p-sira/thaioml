import '@testing-library/jest-dom'
import type { ReactNode } from 'react'
import { fireEvent, render, screen, within } from '@testing-library/react'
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

jest.mock('@/app/actions/profile', () => ({ savePublicProfile: jest.fn() }))
jest.mock('@/app/settings/ThemeSettings', () => function DisplaySettings() { return <h2>Display settings</h2> })
jest.mock('@/app/settings/PrivacySettings', () => function PrivacySettings() { return <h2>Privacy settings</h2> })

const profile = { bio: 'Medical educator', contactEmail: '', links: [], affiliations: [] }

beforeEach(() => {
  window.history.replaceState(null, '', '/settings')
})

function navigate(hash: string) {
  window.history.pushState(null, '', hash)
  fireEvent(window, new HashChangeEvent('hashchange'))
}

it('puts Clerk identity fields beside public details and sign-in methods under Security', () => {
  render(<UserSettingsClient currentTheme="leuko" profile={profile} />)
  const settingsNav = within(screen.getByRole('navigation', { name: 'Settings' }))
  expect(settingsNav.getByRole('link', { name: 'Profile' })).toHaveAttribute('aria-current', 'page')
  expect(screen.getByRole('heading', { name: 'Profile photo and name' })).toBeVisible()
  expect(screen.getByRole('heading', { name: 'Username' })).toBeVisible()
  expect(screen.getByLabelText('Bio')).toHaveValue('Medical educator')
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
  render(<UserSettingsClient currentTheme="leuko" profile={profile} />)
  expect(screen.getByRole('heading', { name: 'Display settings' })).toBeVisible()

  navigate('#/privacy-settings')
  expect(screen.getByRole('heading', { name: 'Privacy settings' })).toBeVisible()

  navigate('#/public-profile')
  expect(screen.getByLabelText('Bio')).toHaveValue('Medical educator')
})
