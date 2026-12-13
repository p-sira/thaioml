/** @jest-environment node */
import worker from '../worker';
import openNext from '../.open-next/worker.js';
import { createClerkClient } from '@clerk/backend';
import { loadEditorialBatch } from '@/lib/editorial-dashboard';

jest.mock('cloudflare:workers', () => ({ env: {} }), { virtual: true });
jest.mock('../.open-next/worker.js', () => ({ fetch: jest.fn() }), { virtual: true });
jest.mock('../.next/server/app/studio.html', () => '<html data-dpl-id="current-build">Studio</html>', { virtual: true });
jest.mock('../.next/server/app/search.html', () => 'Search HTML', { virtual: true });
jest.mock('@clerk/backend', () => {
  const clerk = { authenticateRequest: jest.fn(), users: { getUser: jest.fn() } };
  return { createClerkClient: () => clerk };
});
jest.mock('@/lib/editorial-dashboard', () => ({ loadEditorialBatch: jest.fn() }));

const clerk = createClerkClient();
const assets = { fetch: jest.fn() };
const request = (path, init) => worker.fetch(new Request(new URL(path, 'https://example.com'), init), { ASSETS: assets }, {});
const api = '/api/studio/articles';

beforeEach(() => jest.resetAllMocks());

it('serves the static dashboard document without authorizing or loading drafts', async () => {
  const page = await request('/studio');
  expect(page.headers.get('content-type')).toContain('text/html');
  expect(page.headers.get('speculation-rules')).toBe('"/speculation-rules.json"');
  expect(page.headers.get('vary')).toBe('RSC');
  expect(await page.text()).toBe('<html data-dpl-id="current-build">Studio</html>');
  expect(page.headers.get('x-nextjs-deployment-id')).toBe('current-build');
  expect((await request('/studio', { method: 'HEAD' })).body).toBeNull();
  expect(clerk.authenticateRequest).not.toHaveBeenCalled();
  expect(loadEditorialBatch).not.toHaveBeenCalled();
  expect(openNext.fetch).not.toHaveBeenCalled();
});

it.each(['/studio', '/search/'])('delegates Flight and segment prefetch requests for %s to Next.js', async (path) => {
  for (const prefetchHeaders of [{}, { 'Next-Router-Prefetch': '1', 'Next-Router-Segment-Prefetch': '/_tree' }]) {
    const headers = { RSC: '1', 'x-deployment-id': 'old-build', ...prefetchHeaders };
    const response = new Response('Next.js Flight response');
    openNext.fetch.mockResolvedValueOnce(response);

    expect(await request(`${path}?_rsc=1`, { headers })).toBe(response);
    const [forwarded] = openNext.fetch.mock.lastCall;
    expect(forwarded.url).toBe(`https://example.com${path}?_rsc=1`);
    expect(Object.fromEntries(forwarded.headers)).toEqual(Object.fromEntries(new Headers(headers)));
  }
});

it('serves current versioned assets directly and delegates older versions to OpenNext', async () => {
  const path = '/_next/static/chunks/styles.css';
  assets.fetch.mockResolvedValueOnce(new Response('body {}', { headers: { 'Content-Type': 'text/css' } }));
  const current = await request(`${path}?dpl=current-build`);
  expect(await current.text()).toBe('body {}');
  expect(current.headers.get('cache-control')).toBe('public, max-age=31536000, immutable');
  expect(current.headers.get('content-type')).toBe('text/css');
  expect(openNext.fetch).not.toHaveBeenCalled();

  await request(`${path}?dpl=old-build`);
  expect(openNext.fetch).toHaveBeenCalledTimes(1);
  expect(assets.fetch).toHaveBeenCalledTimes(1);
});

it('does not cache missing or unversioned assets as immutable', async () => {
  const path = '/_next/static/chunks/styles.css';
  assets.fetch.mockResolvedValueOnce(new Response(null, { status: 404 }));
  const missing = await request(`${path}?dpl=current-build`);
  expect(missing.status).toBe(404);
  expect(missing.headers.get('cache-control')).toBeNull();
  assets.fetch.mockResolvedValueOnce(new Response('body {}', { headers: { 'Cache-Control': 'max-age=0' } }));
  expect((await request(path)).headers.get('cache-control')).toBe('max-age=0');
});

it('keeps server actions and draft routes on OpenNext', async () => {
  await request('/studio', { method: 'POST' });
  await request('/studio/editorial/topic');
  await request('/studio/editorial/topic.md');
  expect(openNext.fetch).toHaveBeenCalledTimes(3);
});

it('rejects invalid sessions and readers before GitHub access', async () => {
  clerk.authenticateRequest.mockResolvedValueOnce({ isAuthenticated: false });
  const anonymous = await request(api);
  expect(anonymous.status).toBe(401);
  expect(anonymous.headers.get('cache-control')).toBe('private, no-store');
  expect(clerk.users.getUser).not.toHaveBeenCalled();
  clerk.authenticateRequest.mockResolvedValue({ isAuthenticated: true, toAuth: () => ({ userId: 'user_test' }) });
  clerk.users.getUser.mockResolvedValue({ id: 'user_reader', username: 'reader', publicMetadata: {} });
  expect((await request(api)).status).toBe(403);
  expect(loadEditorialBatch).not.toHaveBeenCalled();
});

it('uses current Clerk assignments for each batch and never caches the response', async () => {
  clerk.authenticateRequest.mockResolvedValue({ isAuthenticated: true, toAuth: () => ({ userId: 'user_test' }) });
  clerk.users.getUser.mockResolvedValueOnce({ id: 'user_sam', username: 'renamed', publicMetadata: { roles: ['author'] } })
    .mockResolvedValueOnce({ id: 'user_sam', username: 'renamed', publicMetadata: {} });
  loadEditorialBatch.mockResolvedValue({ articles: [], hubs: [], nextCursor: null });
  const response = await request(api);
  expect(response.status).toBe(200);
  expect(response.headers.get('cache-control')).toBe('private, no-store');
  expect(clerk.authenticateRequest).toHaveBeenCalledWith(expect.any(Request), {
    acceptsToken: 'session_token', authorizedParties: ['https://example.com'],
  });
  expect(clerk.users.getUser).toHaveBeenCalledWith('user_test');
  expect(loadEditorialBatch).toHaveBeenCalledWith({ userId: 'user_sam', roles: ['author'] }, null, '', false);
  expect((await request(api)).status).toBe(403);
  expect(loadEditorialBatch).toHaveBeenCalledTimes(1);
});

it('streams the dashboard without caching it', async () => {
  clerk.authenticateRequest.mockResolvedValueOnce({ isAuthenticated: true, toAuth: () => ({ userId: 'user_test' }) });
  clerk.users.getUser.mockResolvedValueOnce({ id: 'user_sam', username: 'renamed', publicMetadata: { roles: ['editor'] } });
  const snapshot = Response.json({ articles: [], collections: [], hubs: [], nextCursor: null });
  loadEditorialBatch.mockResolvedValueOnce({ dashboard: snapshot.body });
  const response = await request(api);
  expect(response.body).toBe(snapshot.body);
  expect(response.headers.get('cache-control')).toBe('private, no-store');
  expect(response.headers.get('content-type')).toBe('application/json');
});
