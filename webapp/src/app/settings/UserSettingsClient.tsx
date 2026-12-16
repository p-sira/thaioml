'use client'

import { useSyncExternalStore } from 'react'
import Link from 'next/link'
import { ClerkDegraded, ClerkFailed, ClerkLoaded, ClerkLoading } from '@clerk/nextjs'
import {
  UserProfileAccountPanel,
  UserProfileActiveDevicesSection,
  UserProfileConnectedAccountsSection,
  UserProfileDeleteSection,
  UserProfileEmailSection,
  UserProfileEnterpriseAccountsSection,
  UserProfileMfaSection,
  UserProfilePasskeysSection,
  UserProfilePasswordSection,
  UserProfilePhoneSection,
  UserProfileProfileSection,
  UserProfileProvider,
  UserProfileSecurityPanel,
  UserProfileUsernameSection,
  UserProfileWeb3Section,
} from '@clerk/ui/experimental'
import { Cookie, Palette, Shield, UserRound } from 'lucide-react'
import { buttonStyles } from '@/components/ui/Button'
import { classNames } from '@/lib/classNames'
import type { PublicProfile } from '@/lib/user-profile'
import PrivacySettings from './PrivacySettings'
import PublicProfileSettings from './PublicProfileSettings'
import ThemeSettings from './ThemeSettings'

const sections = [
  { id: 'profile', label: 'Profile', Icon: UserRound },
  { id: 'security', label: 'Security', Icon: Shield },
  { id: 'theme-settings', label: 'Display', Icon: Palette },
  { id: 'privacy-settings', label: 'Privacy', Icon: Cookie },
] as const

function subscribeToHash(onChange: () => void) {
  window.addEventListener('hashchange', onChange)
  return () => window.removeEventListener('hashchange', onChange)
}

function currentSection() {
  return sections.find(({ id }) => location.hash === `#/${id}`)?.id ?? 'profile'
}

export default function UserSettingsClient({
  currentTheme, profileHref, profile, isPublicProfile, hasPublishedCredits
}: {
  currentTheme: string
  profileHref: string
  profile: PublicProfile
  isPublicProfile: boolean
  hasPublishedCredits: boolean
}) {
  const section = useSyncExternalStore(subscribeToHash, currentSection, () => 'profile')

  return (
    <div className="w-full max-w-5xl">
      <h1 className="mb-5 text-2xl font-semibold text-foreground">Settings</h1>
      <div className="grid grid-cols-1 gap-5 lg:grid-cols-[12rem_minmax(0,1fr)]">
        <nav aria-label="Settings" className="flex flex-wrap gap-1 self-start rounded-lg border border-border bg-background p-2 lg:flex-col">
          {sections.map(({ id, label, Icon }) => (
            <a
              key={id}
              href={`#/${id}`}
              aria-current={section === id ? 'page' : undefined}
              className={classNames(
                'inline-flex items-center gap-2 rounded-md px-3 py-2 text-sm text-foreground hover:bg-surface focus-visible:outline-2 focus-visible:outline-accent',
                section === id && 'bg-surface font-semibold',
              )}
            >
              <Icon aria-hidden="true" className="size-4 shrink-0" />
              {label}
            </a>
          ))}
        </nav>
        <section aria-label={sections.find(({ id }) => id === section)?.label} className="min-w-0 rounded-lg border border-border bg-background">
          {section === 'theme-settings' && <ThemeSettings initialTheme={currentTheme} />}
          {section === 'privacy-settings' && <PrivacySettings />}
          {(section === 'profile' || section === 'security') && (
            <div className="p-5 sm:p-6">
              {section === 'profile' && (
                <Link href={profileHref} prefetch={false} className={buttonStyles({ variant: 'secondary', className: 'mb-5' })}>
                  View your profile
                </Link>
              )}
              <ClerkLoading><p role="status" className="text-sm text-foreground-muted">Loading account settings…</p></ClerkLoading>
              <ClerkFailed><p role="alert" className="text-sm text-foreground">Account settings are unavailable. Reload the page to try again.</p></ClerkFailed>
              <ClerkDegraded><p role="status" className="mb-4 text-sm text-foreground">Clerk is reconnecting. Some settings may be unavailable.</p></ClerkDegraded>
              <ClerkLoaded>
                <UserProfileProvider>
                  {section === 'profile' ? (
                    <UserProfileAccountPanel>
                      <UserProfileProfileSection />
                      <UserProfileUsernameSection />
                      <PublicProfileSettings profile={profile} isPublic={isPublicProfile} hasPublishedCredits={hasPublishedCredits} />
                    </UserProfileAccountPanel>
                  ) : (
                    <UserProfileSecurityPanel>
                      <UserProfileEmailSection />
                      <UserProfileConnectedAccountsSection />
                      <UserProfilePhoneSection />
                      <UserProfileEnterpriseAccountsSection />
                      <UserProfileWeb3Section />
                      <UserProfilePasswordSection />
                      <UserProfilePasskeysSection />
                      <UserProfileMfaSection />
                      <UserProfileActiveDevicesSection />
                      <UserProfileDeleteSection />
                    </UserProfileSecurityPanel>
                  )}
                </UserProfileProvider>
              </ClerkLoaded>
            </div>
          )}
        </section>
      </div>
    </div>
  )
}
