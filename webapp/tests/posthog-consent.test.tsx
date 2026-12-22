/** @jest-environment-options {"url":"https://www.thaioml.org/"} */
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import posthog from 'posthog-js';
import { CookieBanner } from '@/components/CookieBanner';
import PrivacySettings from '@/app/settings/PrivacySettings';
import { analyticsConsentCookie, clearBrowserCookie, setBrowserCookie } from '@/lib/browserCookies';

jest.mock('posthog-js', () => ({
  __esModule: true,
  default: {
    init: jest.fn(),
    opt_in_capturing: jest.fn(),
    opt_out_capturing: jest.fn(),
    capture: jest.fn(),
  },
}));

const originalEnv = process.env;

beforeEach(() => {
  jest.clearAllMocks();
  process.env = { ...originalEnv, NEXT_PUBLIC_POSTHOG_PROJECT_TOKEN: 'test-project-token' };
  clearBrowserCookie(analyticsConsentCookie);
});

afterEach(() => {
  process.env = originalEnv;
  clearBrowserCookie(analyticsConsentCookie);
});

test.each([null, 'denied', 'granted'])('pageview initialization respects consent %s', async consent => {
  if (consent) document.cookie = `cookie_consent=${consent}; path=/`;
  await jest.isolateModulesAsync(async () => {
    const { default: isolatedPosthog } = await import('posthog-js');
    await (await import('@/lib/browserAnalytics')).initializeAnalytics();
    if (consent === 'granted') {
      expect(isolatedPosthog.init).toHaveBeenCalledWith('test-project-token', expect.objectContaining({
        capture_pageview: 'history_change',
        opt_out_capturing_by_default: true,
      }));
    } else {
      expect(isolatedPosthog.init).not.toHaveBeenCalled();
    }
  });
});

test('accepting the banner starts analytics and revoking consent stops capture', async () => {
  render(<CookieBanner />);
  fireEvent.click(screen.getByRole('button', { name: 'Accept' }));
  expect(document.cookie).toContain('cookie_consent=granted');
  await waitFor(() => expect(posthog.init).toHaveBeenCalledTimes(1));
  const [, config] = jest.mocked(posthog.init).mock.calls[0];
  config?.loaded?.(posthog);
  expect(posthog.opt_in_capturing).toHaveBeenCalledWith({ captureEventName: false });

  const filterEvent = config?.before_send;
  if (typeof filterEvent !== 'function') throw new Error('Missing consent check');
  const searchUrl = 'https://example.invalid/search/?q=sample+query';
  const event = {
    uuid: '00000000-0000-4000-8000-000000000000',
    event: '$pageview',
    properties: { $pathname: '/search/', $current_url: searchUrl, $referrer: searchUrl, $session_entry_url: searchUrl },
    $set_once: { $initial_current_url: searchUrl },
  };
  expect(filterEvent(event)).toBe(event);
  expect(event.properties).toEqual({
    $pathname: '/search/',
    $current_url: 'https://example.invalid/search/',
    $referrer: 'https://example.invalid/search/',
    $session_entry_url: 'https://example.invalid/search/',
  });
  expect(event.$set_once.$initial_current_url).toBe('https://example.invalid/search/');
  expect(filterEvent({ ...event, properties: { $current_url: 'https://example.invalid/certificates/sensitive-id' } })).toBeNull();
  expect(filterEvent({ ...event, properties: { $current_url: 'https://example.invalid/sign-in?redirect_url=%2Fstudio%2Fcertificates%2Fsensitive-id' } })).toBeNull();
  expect(filterEvent({ ...event, $set_once: { $initial_referrer: 'https://example.invalid/studio/certificates/sensitive-id' } })).toBeNull();

  clearBrowserCookie(analyticsConsentCookie);
  expect(filterEvent(event)).toBeNull();
  document.cookie = 'cookie_consent=granted; path=/';
  render(<PrivacySettings />);
  fireEvent.click(screen.getByRole('radio', { name: 'Opt-out' }));
  fireEvent.click(screen.getByRole('button', { name: 'Save Preferences' }));
  expect(posthog.opt_out_capturing).toHaveBeenCalledTimes(1);
  expect(document.cookie).toContain('cookie_consent=denied');
  expect(filterEvent(event)).toBeNull();
});

test('declining the banner leaves analytics off on a first visit', async () => {
  render(<CookieBanner />);
  await jest.isolateModulesAsync(async () => {
    const { default: isolatedPosthog } = await import('posthog-js');
    await (await import('@/lib/browserAnalytics')).initializeAnalytics();
    expect(isolatedPosthog.init).not.toHaveBeenCalled();
  });
  fireEvent.click(screen.getByRole('button', { name: 'Decline' }));
  expect(posthog.capture).not.toHaveBeenCalled();
  expect(document.cookie).toContain('cookie_consent=denied');
});

test.each([['Accept', 'granted'], ['Decline', 'denied']])('%s persists across page loads and replaces a stale host cookie', (button, consent) => {
  document.cookie = 'cookie_consent=invalid; path=/';
  const page = render(<CookieBanner />);
  fireEvent.click(screen.getByRole('button', { name: button }));
  expect(document.cookie.split('; ').filter(cookie => cookie.startsWith('cookie_consent='))).toEqual([`cookie_consent=${consent}`]);
  page.unmount();
  render(<CookieBanner />);
  expect(screen.queryByRole('complementary', { name: 'Cookie consent' })).toBeNull();
});

test('a restored page rechecks consent recorded after it mounted', () => {
  render(<CookieBanner />);
  expect(screen.getByRole('button', { name: 'Accept' })).toBeTruthy();
  setBrowserCookie(analyticsConsentCookie, 'denied', 180 * 86400);
  act(() => window.dispatchEvent(new Event('pageshow')));
  expect(screen.queryByRole('button', { name: 'Accept' })).toBeNull();
});

test('saving privacy preferences dismisses an already visible banner', () => {
  render(<><CookieBanner /><PrivacySettings /></>);
  expect(screen.getByRole('button', { name: 'Accept' })).toBeTruthy();
  fireEvent.click(screen.getByRole('button', { name: 'Save Preferences' }));
  expect(screen.queryByRole('button', { name: 'Accept' })).toBeNull();
});
