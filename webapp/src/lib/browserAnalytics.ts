'use client'

import posthog from 'posthog-js'
import { analyticsConsentCookie, getBrowserCookie, setBrowserCookie } from './browserCookies'

const consentMaxAge = 60 * 60 * 24 * 180
export const analyticsConsentChangeEvent = 'analytics-consent-change'
let initialized = false

export function getAnalyticsConsent() {
  if (typeof document === 'undefined') return null
  try {
    const value = getBrowserCookie(analyticsConsentCookie)
    return value === 'granted' || value === 'denied' ? value : null
  } catch {
    return null
  }
}

function redactSearchQuery(properties?: Record<string, unknown>) {
  if (!properties) return
  for (const [key, value] of Object.entries(properties)) {
    if (typeof value !== 'string' || (!key.endsWith('_url') && !key.endsWith('_referrer') && key !== '$referrer')) continue
    const url = URL.parse(value)
    if (url?.searchParams.has('q')) {
      url.searchParams.delete('q')
      properties[key] = url.href
    }
  }
}

function containsCertificateLink(value: unknown): boolean {
  if (typeof value === 'string') {
    return /(?:\/|%2f)certificates(?:\/|%2f|%3f|%23|[?#]|$)/i.test(value);
  }
  return Boolean(value && typeof value === 'object' && Object.values(value).some(containsCertificateLink));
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
    before_send: event => {
      if (!event || getAnalyticsConsent() !== 'granted' ||
          containsCertificateLink(window.location.pathname) || containsCertificateLink(event)) return null
      redactSearchQuery(event.properties)
      redactSearchQuery(event.$set)
      redactSearchQuery(event.$set_once)
      return event
    },
    mask_personal_data_properties: true,
    custom_personal_data_properties: ['q'],
    mask_all_text: true,
    mask_all_element_attributes: true,
    disable_session_recording: true,
  })
  initialized = true
}

export function setAnalyticsConsent(consent: 'granted' | 'denied') {
  const previous = getAnalyticsConsent()
  setBrowserCookie(analyticsConsentCookie, consent, consentMaxAge)
  window.dispatchEvent(new Event(analyticsConsentChangeEvent))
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
