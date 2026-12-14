'use client'

import { analyticsConsentCookie, clearBrowserCookie } from '@/lib/browserCookies'
import { Button } from '@/components/ui/Button'

export default function CookiePreferences({ thai = false }: { thai?: boolean }) {
  function changePreferences() {
    clearBrowserCookie(analyticsConsentCookie)
    window.location.reload()
  }

  return (
    <Button onClick={changePreferences}>
      {thai ? 'เปลี่ยนการตั้งค่าคุกกี้' : 'Change cookie preferences'}
    </Button>
  )
}
