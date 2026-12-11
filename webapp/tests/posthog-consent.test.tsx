import { fireEvent, render, screen } from '@testing-library/react';
import posthog from 'posthog-js';
import { CookieBanner } from '@/components/CookieBanner';
import PrivacySettings from '@/app/settings/PrivacySettings';

jest.mock('posthog-js', () => ({
  __esModule: true,
  default: {
    init: jest.fn(),
    opt_in_capturing: jest.fn(),
    opt_out_capturing: jest.fn(),
    capture: jest.fn(),
  },
}));

jest.mock('posthog-js/react', () => ({ PostHogProvider: () => null }));

const originalEnv = process.env;

beforeEach(() => {
  jest.clearAllMocks();
  process.env = { ...originalEnv, NEXT_PUBLIC_POSTHOG_PROJECT_TOKEN: 'test-project-token' };
  document.cookie = 'cookie_consent=; path=/; max-age=0';
});

afterEach(() => {
  process.env = originalEnv;
  document.cookie = 'cookie_consent=; path=/; max-age=0';
});

test.each([null, 'denied', 'granted'])('pageview initialization respects consent %s', async consent => {
  if (consent) document.cookie = `cookie_consent=${consent}; path=/`;
  await jest.isolateModulesAsync(async () => {
    const { default: isolatedPosthog } = await import('posthog-js');
    await import('@/components/PostHogProvider');
    expect(isolatedPosthog.init).toHaveBeenCalledWith('test-project-token', expect.objectContaining({
      capture_pageview: 'history_change',
      opt_out_capturing_by_default: consent !== 'granted',
    }));
  });
});

test('accepting the banner opts in and records the current pageview', () => {
  render(<CookieBanner />);
  fireEvent.click(screen.getByRole('button', { name: 'Accept' }));
  expect(posthog.opt_in_capturing).toHaveBeenCalledTimes(1);
  expect(posthog.capture).toHaveBeenCalledWith('$pageview');
  expect(document.cookie).toContain('cookie_consent=granted');
});

test('declining the banner does not opt in or record a pageview', () => {
  render(<CookieBanner />);
  fireEvent.click(screen.getByRole('button', { name: 'Decline' }));
  expect(posthog.opt_in_capturing).not.toHaveBeenCalled();
  expect(posthog.capture).not.toHaveBeenCalled();
  expect(document.cookie).toContain('cookie_consent=denied');
});

test('revoking consent opts out of analytics', () => {
  document.cookie = 'cookie_consent=granted; path=/';
  render(<PrivacySettings />);
  fireEvent.click(screen.getByRole('radio', { name: 'Opt-out' }));
  fireEvent.click(screen.getByRole('button', { name: 'Save Preferences' }));
  expect(posthog.opt_out_capturing).toHaveBeenCalledTimes(1);
  expect(document.cookie).toContain('cookie_consent=denied');
});
