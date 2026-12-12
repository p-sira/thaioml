'use client'

import { ClerkProvider } from '@clerk/nextjs'
import { dark } from '@clerk/themes'
import { useEffect, useState } from 'react'
import { getBrowserCookie } from '@/lib/browserCookies'
import { isTheme, type Theme } from '@/lib/theme'

// Only mount ClerkProvider when explicitly enabled via env var.
// Set NEXT_PUBLIC_CLERK_ENABLED=false in CI to skip Clerk entirely
// so the app hydrates without hitting a non-existent Clerk backend.
const HAS_CLERK = process.env.NEXT_PUBLIC_CLERK_ENABLED !== 'false'

export function ClerkThemeProvider({
  children,
  initialTheme
}: {
  children: React.ReactNode
  initialTheme: Theme
}) {
  const [theme, setTheme] = useState<Theme>(initialTheme)

  useEffect(() => {
    const handleThemeChange = () => {
      const bodyTheme = document.body.getAttribute('data-md-color-scheme')
      const savedTheme = getBrowserCookie('thaioml-theme')
      const currentTheme = isTheme(bodyTheme) ? bodyTheme : (isTheme(savedTheme) ? savedTheme : 'leuko')
      setTheme(currentTheme)
    }

    window.addEventListener('theme-change', handleThemeChange)
    handleThemeChange() // Initialize immediately on mount
    return () => window.removeEventListener('theme-change', handleThemeChange)
  }, [])

  if (!HAS_CLERK) {
    return <>{children}</>
  }

  return (
    <ClerkProvider
      appearance={{
        theme: theme === 'darkroom' ? dark : undefined,
        variables: {
          colorBackground: 'var(--md-default-bg-color)',
          colorForeground: 'var(--md-default-fg-color)',
          colorMutedForeground: 'var(--md-default-fg-color--light)',
          colorInput: 'var(--md-code-bg-color)',
          colorInputForeground: 'var(--md-default-fg-color)',
          colorPrimary: 'var(--md-accent-fg-color)',
          colorNeutral: 'var(--md-default-fg-color)',
        },
        elements: {
          userButtonPopoverActionButton: {
            color: 'var(--md-default-fg-color)',
          },
          userButtonPopoverActionButtonIconBox: {
            color: 'var(--md-default-fg-color)',
          },
          userButtonPopoverActionButtonText: {
            color: 'var(--md-default-fg-color)',
          }
        }
      }}
      localization={{
        userButton: {
          action__manageAccount: "Settings",
        },
        userProfile: {
          start: { headerTitle__account: 'Profile' },
        }
      }}
    >
      {children}
    </ClerkProvider>
  )
}
