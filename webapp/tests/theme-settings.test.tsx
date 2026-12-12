import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import ThemeSettings from '@/app/settings/ThemeSettings'
import { updateThemeSettings } from '@/app/actions/theme'
import { ThemeProvider } from '@/components/ThemeProvider'
import { getBrowserCookie, setBrowserCookie, clearBrowserCookie } from '@/lib/browserCookies'

jest.mock('@clerk/nextjs', () => ({
  useUser: () => ({ isLoaded: true, user: null }),
}))
jest.mock('next/navigation', () => ({ useRouter: () => ({ refresh: jest.fn() }) }))
jest.mock('@/app/actions/theme', () => ({ updateThemeSettings: jest.fn() }))

beforeEach(() => {
  jest.clearAllMocks()
  Object.defineProperty(window, 'matchMedia', {
    configurable: true,
    value: jest.fn(() => ({
      matches: true,
      addEventListener: jest.fn(),
      removeEventListener: jest.fn(),
    })),
  })
  clearBrowserCookie('thaioml-theme')
})

afterEach(() => clearBrowserCookie('thaioml-theme'))

function displayedTheme() {
  return document.body.getAttribute('data-md-color-scheme')
}

test('selection previews the whole page and leaving restores the saved preference', () => {
  setBrowserCookie('thaioml-theme', 'leuko', 3600)
  const { rerender } = render(<ThemeProvider><ThemeSettings /></ThemeProvider>)
  expect(displayedTheme()).toBe('leuko')

  fireEvent.click(screen.getByRole('button', { name: 'Darkroom' }))
  expect(displayedTheme()).toBe('darkroom')
  expect(screen.getByRole('button', { name: 'Darkroom' }).getAttribute('aria-pressed')).toBe('true')
  fireEvent.click(screen.getByRole('button', { name: 'Progressnote' }))
  expect(displayedTheme()).toBe('progressnote')
  expect(getBrowserCookie('thaioml-theme')).toBe('leuko')
  expect(updateThemeSettings).not.toHaveBeenCalled()

  rerender(<ThemeProvider>{null}</ThemeProvider>)
  expect(displayedTheme()).toBe('leuko')
})

test('saving the preview persists it after leaving settings', async () => {
  setBrowserCookie('thaioml-theme', 'leuko', 3600)
  jest.mocked(updateThemeSettings).mockResolvedValueOnce(undefined)
  const { rerender } = render(<ThemeProvider><ThemeSettings /></ThemeProvider>)

  fireEvent.click(screen.getByRole('button', { name: 'Darkroom' }))
  fireEvent.click(screen.getByRole('button', { name: 'Save Preferences' }))
  await waitFor(() => expect(getBrowserCookie('thaioml-theme')).toBe('darkroom'))
  expect(updateThemeSettings).toHaveBeenCalledWith('darkroom')

  rerender(<ThemeProvider>{null}</ThemeProvider>)
  expect(displayedTheme()).toBe('darkroom')
})

test('discarding a preview without a saved cookie restores the system theme', () => {
  const { rerender } = render(<ThemeProvider><ThemeSettings /></ThemeProvider>)
  expect(displayedTheme()).toBe('darkroom')
  expect(screen.getByRole('button', { name: 'Darkroom' }).getAttribute('aria-pressed')).toBe('true')
  fireEvent.click(screen.getByRole('button', { name: 'Progressnote' }))
  expect(displayedTheme()).toBe('progressnote')
  rerender(<ThemeProvider>{null}</ThemeProvider>)
  expect(displayedTheme()).toBe('darkroom')
  expect(getBrowserCookie('thaioml-theme')).toBeNull()
})
