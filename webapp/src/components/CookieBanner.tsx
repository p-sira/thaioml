'use client'

import { useState, useEffect } from 'react'
import { analyticsConsentChangeEvent, getAnalyticsConsent, initializeAnalytics, setAnalyticsConsent } from '@/lib/browserAnalytics'

export function CookieBanner() {
  const [show, setShow] = useState(false)

  useEffect(() => {
    void initializeAnalytics()
    function syncConsent() {
      setShow(!getAnalyticsConsent())
    }
    syncConsent()
    window.addEventListener(analyticsConsentChangeEvent, syncConsent)
    window.addEventListener('pageshow', syncConsent)
    document.addEventListener('visibilitychange', syncConsent)
    return () => {
      window.removeEventListener(analyticsConsentChangeEvent, syncConsent)
      window.removeEventListener('pageshow', syncConsent)
      document.removeEventListener('visibilitychange', syncConsent)
    }
  }, [])

  const accept = () => {
    setAnalyticsConsent('granted')
    setShow(false)
  }

  const decline = () => {
    setAnalyticsConsent('denied')
    setShow(false)
  }

  if (!show) return null

  return (
    <aside aria-label="Cookie consent" className="fixed bottom-0 w-full bg-slate-900 text-white p-4 flex flex-wrap sm:flex-nowrap gap-3 justify-between items-center z-50 shadow-lg">
      <p className="text-sm">We use cookies to analyze traffic and improve our services. By clicking &quot;Accept&quot;, you consent to our use of cookies.</p>
      <div className="flex shrink-0 gap-4">
        <button onClick={decline} className="text-sm underline text-slate-300 hover:text-white">Decline</button>
        <button onClick={accept} className="bg-blue-600 hover:bg-blue-500 text-white px-4 py-2 rounded text-sm font-medium transition-colors">Accept</button>
      </div>
    </aside>
  )
}
