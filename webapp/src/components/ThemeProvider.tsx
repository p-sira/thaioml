'use client'

import { useUser } from '@clerk/nextjs'
import { useEffect } from 'react'
import { getBrowserCookie, setBrowserCookie } from '@/lib/browserCookies'
import { applyCurrentTheme } from '@/lib/browserTheme'
import { isTheme } from '@/lib/theme'

const THEME_MAX_AGE = 60 * 60 * 24 * 365

/**
 * Inner component that calls useUser() — must only be rendered inside <ClerkProvider>.
 * Reconciles the user's Clerk publicMetadata theme with the local cookie.
 */
function ClerkThemeSync({ children }: { children: React.ReactNode }) {
  const { user, isLoaded } = useUser()

  useEffect(() => {
    if (!isLoaded || !user) return

    const dbTheme = user.publicMetadata?.theme

    if (isTheme(dbTheme)) {
      const localTheme = getBrowserCookie('thaioml-theme')

      if (dbTheme !== localTheme) {
        setBrowserCookie('thaioml-theme', dbTheme, THEME_MAX_AGE)
        applyCurrentTheme()
      }
    }
  }, [user, isLoaded])

  return <>{children}</>
}

export function ThemeProvider({ children }: { children: React.ReactNode }) {
  const isClerkEnabled = process.env.NEXT_PUBLIC_CLERK_ENABLED !== 'false'
  // Apply the current theme on mount and when the system preference changes.
  // This runs regardless of Clerk state.
  useEffect(() => {
    applyCurrentTheme()

    const mediaQuery = window.matchMedia('(prefers-color-scheme: dark)');
    const handleMediaChange = () => {
      if (!isTheme(getBrowserCookie('thaioml-theme'))) {
        applyCurrentTheme();
      }
    };
    mediaQuery.addEventListener('change', handleMediaChange);

    return () => {
      mediaQuery.removeEventListener('change', handleMediaChange);
    }
  }, [])

  // When Clerk is enabled, wrap children in ClerkThemeSync to reconcile
  // publicMetadata theme with the local cookie. When disabled (e.g., CI),
  // skip it entirely — useUser() must not be called outside ClerkProvider.
  if (isClerkEnabled) {
    return <ClerkThemeSync>{children}</ClerkThemeSync>
  }
  return <>{children}</>
}
