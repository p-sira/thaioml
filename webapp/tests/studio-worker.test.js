/** @jest-environment node */
import worker from '../worker';
import openNext from '../.open-next/worker.js';
import { createClerkClient } from '@clerk/backend';
import { loadEditorialBatch } from '@/lib/editorial-dashboard';

jest.mock('cloudflare:workers', () => ({ env: {} }), { virtual: true });
jest.mock('../.open-next/worker.js', () => ({ fetch: jest.fn() }), { virtual: true });
jest.mock('../.next/server/app/studio.html', () => '<html>Studio</html>', { virtual: true });
jest.mock('../.next/server/app/studio.rsc', () => 'Studio Flight', { virtual: true });
jest.mock('@clerk/backend', () => {
  const clerk = { authenticateRequest: jest.fn(), users: { getUser: jest.fn() } };
  return { createClerkClient: () => clerk };
});
jest.mock('@/lib/editorial-dashboard', () => ({ loadEditorialBatch: jest.fn() }));

const clerk = createClerkClient();
const request = (path, init) => worker.fetch(new Request(new URL(path, 'https://example.com'), init), {}, {});
const api = '/api/studio/articles';

beforeEach(() => jest.resetAllMocks());

it('serves separate static documents and navigation responses without authorizing or loading drafts', async () => {
  const page = await request('/studio');
  expect(page.headers.get('content-type')).toContain('text/html');
  expect(page.headers.get('vary')).toBe('RSC');
  expect(await page.text()).toBe('<html>Studio</html>');
  const flight = await request('/studio/?_rsc=1', { headers: { RSC: '1' } });
  expect(flight.headers.get('content-type')).toBe('text/x-component');
  expect(await flight.text()).toBe('Studio Flight');
  expect((await request('/studio', { method: 'HEAD' })).body).toBeNull();
  expect(clerk.authenticateRequest).not.toHaveBeenCalled();
  expect(loadEditorialBatch).not.toHaveBeenCalled();
  expect(openNext.fetch).not.toHaveBeenCalled();
});

it('keeps server actions and draft routes on OpenNext', async () => {
  await request('/studio', { method: 'POST' });
  await request('/studio/webapp/content/docs/editorial/topic.md');
  expect(openNext.fetch).toHaveBeenCalledTimes(2);
});

it('rejects invalid sessions and readers before GitHub access', async () => {
  clerk.authenticateRequest.mockResolvedValueOnce({ isAuthenticated: false });
  const anonymous = await request(api);
  expect(anonymous.status).toBe(401);
  expect(anonymous.headers.get('cache-control')).toBe('private, no-store');
  expect(clerk.users.getUser).not.toHaveBeenCalled();
  clerk.authenticateRequest.mockResolvedValue({ isAuthenticated: true, toAuth: () => ({ userId: 'user_test' }) });
  clerk.users.getUser.mockResolvedValue({ username: 'reader', publicMetadata: {} });
  expect((await request(api)).status).toBe(403);
  expect(loadEditorialBatch).not.toHaveBeenCalled();
});

it('uses current Clerk assignments for each batch and never caches the response', async () => {
  clerk.authenticateRequest.mockResolvedValue({ isAuthenticated: true, toAuth: () => ({ userId: 'user_test' }) });
  clerk.users.getUser.mockResolvedValueOnce({ username: 'sam', publicMetadata: { roles: ['author'] } })
    .mockResolvedValueOnce({ username: 'sam', publicMetadata: {} });
  loadEditorialBatch.mockResolvedValue({ articles: [], hubs: [], nextCursor: null });
  const response = await request(api);
  expect(response.status).toBe(200);
  expect(response.headers.get('cache-control')).toBe('private, no-store');
  expect(clerk.authenticateRequest).toHaveBeenCalledWith(expect.any(Request), {
    acceptsToken: 'session_token', authorizedParties: ['https://example.com'],
  });
  expect(clerk.users.getUser).toHaveBeenCalledWith('user_test');
  expect(loadEditorialBatch).toHaveBeenCalledWith({ username: 'sam', roles: ['author'] }, null);
  expect((await request(api)).status).toBe(403);
  expect(loadEditorialBatch).toHaveBeenCalledTimes(1);
});
