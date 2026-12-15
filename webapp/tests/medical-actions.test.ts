/** @jest-environment node */

import { auth } from '@clerk/nextjs/server';
import { cookies } from 'next/headers';
import { autoLinkContent, getSnomedSuggestion } from '@/app/actions/medical';

jest.mock('@clerk/nextjs/server', () => ({ auth: jest.fn() }));
jest.mock('next/headers', () => ({ cookies: jest.fn() }));

const previousBackendUrl = process.env.BACKEND_URL;

afterEach(() => {
  jest.restoreAllMocks();
  if (previousBackendUrl === undefined) delete process.env.BACKEND_URL;
  else process.env.BACKEND_URL = previousBackendUrl;
});

test.each([undefined, 'denied', 'granted'])('forwards terminology consent for cookie value %s', async consent => {
  process.env.BACKEND_URL = 'https://backend.example.invalid';
  jest.mocked(auth).mockResolvedValue({
    getToken: jest.fn().mockResolvedValue('synthetic-token'),
  } as unknown as Awaited<ReturnType<typeof auth>>);
  jest.mocked(cookies).mockResolvedValue({
    get: () => consent ? { name: 'cookie_consent', value: consent } : undefined,
  } as unknown as Awaited<ReturnType<typeof cookies>>);
  const fetcher = jest.spyOn(globalThis, 'fetch')
    .mockResolvedValueOnce(Response.json({ candidates: [] }))
    .mockResolvedValueOnce(Response.json({ body: 'Article', links: {} }));

  await getSnomedSuggestion('Example');
  await autoLinkContent('Article');

  expect(fetcher).toHaveBeenCalledTimes(2);
  for (const [, options] of fetcher.mock.calls) {
    const headers = new Headers(options?.headers);
    expect(headers.get('X-Analytics-Consent')).toBe(consent === 'granted' ? 'granted' : null);
    expect(headers.has('Cookie')).toBe(false);
  }
});

test.each(['database', 'translate'] as const)('sends picker mode %s to the terminology search endpoint', async mode => {
  process.env.BACKEND_URL = 'https://backend.example.invalid';
  jest.mocked(auth).mockResolvedValue({
    getToken: jest.fn().mockResolvedValue('synthetic-token'),
  } as unknown as Awaited<ReturnType<typeof auth>>);
  jest.mocked(cookies).mockResolvedValue({
    get: () => undefined,
  } as unknown as Awaited<ReturnType<typeof cookies>>);
  const fetcher = jest.spyOn(globalThis, 'fetch')
    .mockResolvedValue(Response.json({ candidates: [] }));

  await getSnomedSuggestion('Example', mode);

  expect(fetcher).toHaveBeenCalledWith('https://backend.example.invalid/snomed-search', expect.objectContaining({
    body: JSON.stringify({ query: 'Example', translate: mode === 'translate' }),
  }));
});
