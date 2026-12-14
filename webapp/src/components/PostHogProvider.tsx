'use client'

import posthog from 'posthog-js'
import { PostHogProvider as PHProvider } from 'posthog-js/react'
import { initializeAnalytics } from '@/lib/browserAnalytics'

if (typeof window !== 'undefined') initializeAnalytics()

export function PostHogProvider({ children }: { children: React.ReactNode }) {
  return <PHProvider client={posthog}>{children}</PHProvider>
}
