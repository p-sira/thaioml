export const analyticsConsentCookie = 'cookie_consent'

const PRODUCTION_HOST = 'thaioml.org'

function cookieDomain() {
  const { hostname } = window.location
  return hostname === PRODUCTION_HOST || hostname.endsWith(`.${PRODUCTION_HOST}`)
    ? `; domain=.${PRODUCTION_HOST}`
    : ''
}

export function getBrowserCookie(name: string) {
  const prefix = `${encodeURIComponent(name)}=`
  const cookie = document.cookie.split(';').map((item) => item.trimStart()).find((item) => item.startsWith(prefix))
  return cookie ? decodeURIComponent(cookie.slice(prefix.length)) : null
}

export function setBrowserCookie(name: string, value: string, maxAge: number) {
  const secure = window.location.protocol === 'https:' ? '; Secure' : ''
  const domain = cookieDomain()
  const cookieName = encodeURIComponent(name)
  // Remove legacy host-only consent cookies that can shadow the shared cookie.
  if (name === analyticsConsentCookie && domain) {
    document.cookie = `${cookieName}=; path=/; max-age=0; SameSite=Lax${secure}`
  }
  document.cookie = `${cookieName}=${encodeURIComponent(value)}; path=/; max-age=${maxAge}; SameSite=Lax${domain}${secure}`
}

export function clearBrowserCookie(name: string) {
  setBrowserCookie(name, '', 0)
}
