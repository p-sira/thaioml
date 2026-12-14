'use client'

import posthog from 'posthog-js'
import { getBrowserCookie, setBrowserCookie } from './browserCookies'

const consentCookie = 'cookie_consent'
const consentMaxAge = 60 * 60 * 24 * 180
let initialized = false

export function getAnalyticsConsent() {
  if (typeof document === 'undefined') return null
  try {
    const value = getBrowserCookie(consentCookie)
    return value === 'granted' || value === 'denied' ? value : null
  } catch {
    return null
  }
}

export function initializeAnalytics() {
  const projectToken = process.env.NEXT_PUBLIC_POSTHOG_PROJECT_TOKEN || process.env.NEXT_PUBLIC_POSTHOG_KEY
  if (initialized || !projectToken || getAnalyticsConsent() !== 'granted') return

  posthog.init(projectToken, {
    api_host: process.env.NEXT_PUBLIC_POSTHOG_HOST || 'https://us.i.posthog.com',
    capture_pageview: 'history_change',
    opt_out_capturing_by_default: true,
    opt_out_persistence_by_default: true,
    loaded: () => {
      if (getAnalyticsConsent() === 'granted') posthog.opt_in_capturing({ captureEventName: false })
    },
    before_send: event => getAnalyticsConsent() === 'granted' ? event : null,
  })
  initialized = true
}

export function setAnalyticsConsent(consent: 'granted' | 'denied') {
  const previous = getAnalyticsConsent()
  setBrowserCookie(consentCookie, consent, consentMaxAge)
  if (getAnalyticsConsent() === 'granted') {
    if (initialized) {
      posthog.opt_in_capturing({ captureEventName: false })
      if (previous !== 'granted') posthog.capture('$pageview')
    } else {
      initializeAnalytics()
    }
  } else if (initialized) {
    posthog.opt_out_capturing()
  }
}
