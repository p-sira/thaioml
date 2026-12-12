import { getBrowserCookie } from './browserCookies'
import { isTheme, type Theme } from './theme'

let previewTheme: Theme | null = null

export function getDisplayedTheme() {
  const theme = document.body.getAttribute('data-md-color-scheme')
  return isTheme(theme) ? theme : null
}

export function subscribeToTheme(listener: () => void) {
  window.addEventListener('theme-change', listener)
  return () => window.removeEventListener('theme-change', listener)
}

export function applyCurrentTheme() {
  const savedTheme = getBrowserCookie('thaioml-theme')
  const theme = previewTheme ?? (isTheme(savedTheme)
    ? savedTheme
    : window.matchMedia('(prefers-color-scheme: dark)').matches ? 'darkroom' : 'leuko')

  document.body.setAttribute('data-md-color-scheme', theme)
  window.dispatchEvent(new Event('theme-change'))
}

export function setThemePreview(theme: Theme | null) {
  previewTheme = theme
  applyCurrentTheme()
}
