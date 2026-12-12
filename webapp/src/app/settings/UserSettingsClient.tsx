'use client'

import { UserProfile } from '@clerk/nextjs'
import ThemeSettings from './ThemeSettings'
import PrivacySettings from './PrivacySettings'
import PublicProfileSettings from './PublicProfileSettings'
import type { PublicProfile } from '@/lib/user-profile'
import { Palette, Cookie, UserRound } from 'lucide-react'

export default function UserSettingsClient({
  currentTheme, profile
}: {
  currentTheme: string
  profile: PublicProfile
}) {
  return (
    <UserProfile routing="hash">
      <UserProfile.Page label="Public Profile" labelIcon={<UserRound className="w-4 h-4" />} url="public-profile">
        <PublicProfileSettings profile={profile} />
      </UserProfile.Page>
      <UserProfile.Page 
        label="Display Settings" 
        labelIcon={<Palette className="w-4 h-4" />} 
        url="theme-settings"
      >
        <ThemeSettings initialTheme={currentTheme} />
      </UserProfile.Page>
      <UserProfile.Page 
        label="Privacy Settings" 
        labelIcon={<Cookie className="w-4 h-4" />} 
        url="privacy-settings"
      >
        <PrivacySettings />
      </UserProfile.Page>
    </UserProfile>
  )
}
