/** @jest-environment node */
import { packPage } from '@/lib/library-page';
import worker, { StudioArticle } from '../worker';
import openNext from '../.open-next/worker.js';
import { createClerkClient } from '@clerk/backend';
import { loadEditorialBatch } from '@/lib/editorial-dashboard';

jest.mock('../.source/media.json', () => [`/api/media/topic/${'a'.repeat(64)}.png`], { virtual: true });
jest.mock('cloudflare:workers', () => ({ env: {} }), { virtual: true });
jest.mock('../.open-next/library-pages.json', () => ({ docs: ['/about'], resources: ['current-build'] }), { virtual: true });
jest.mock('../.open-next/worker.js', () => ({ fetch: jest.fn() }), { virtual: true });
jest.mock('../.next/server/app/studio.html', () => '<html data-dpl-id="current-build">Studio</html>', { virtual: true });
jest.mock('../.next/server/app/studio.segments/_tree.segment.rsc', () => Uint8Array.of(1, 0, 255).buffer, { virtual: true });
jest.mock('../.next/server/app/studio.segments/studio/__PAGE__.segment.rsc', () => Uint8Array.of(2, 0, 255).buffer, { virtual: true });
jest.mock('../.next/server/app/search.html', () => 'Search HTML', { virtual: true });
jest.mock('@clerk/backend', () => {
  const clerk = { authenticateRequest: jest.fn(), users: { getUser: jest.fn() } };
  return { createClerkClient: () => clerk };
});
jest.mock('@/lib/editorial-dashboard', () => ({ loadEditorialBatch: jest.fn() }));

const clerk = createClerkClient();
const assets = { fetch: jest.fn() };
const article = new StudioArticle({}, { ASSETS: assets });
const request = (path, init) => worker.fetch(new Request(new URL(path, 'https://example.com'), init), {
  ASSETS: assets, STUDIO_ARTICLE: { getByName: () => article },
}, {});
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

const segmentHeaders = {
  RSC: '1',
  'Next-Router-Prefetch': '1',
  'Next-Router-Segment-Prefetch': '/_tree',
  'x-deployment-id': 'current-build',
};

describe.each(['/studio', '/studio/'])('Studio segment prefetches for %s', (path) => {
  it.each([['/_tree', 1], ['/studio/__PAGE__', 2]])('serves the generated %s bytes', async (segment, byte) => {
    const response = await request(`${path}?_rsc=1`, {
      headers: { ...segmentHeaders, 'Next-Router-Segment-Prefetch': segment, 'Next-Url': '/test-article' },
    });
    expect(response.status).toBe(200);
    expect(new Uint8Array(await response.arrayBuffer())).toEqual(Uint8Array.of(byte, 0, 255));
    expect(Object.fromEntries(response.headers)).toEqual({
      'content-type': 'text/x-component',
      'cache-control': 'private, no-store',
      vary: 'rsc, next-router-state-tree, next-router-prefetch, next-router-segment-prefetch',
      'x-nextjs-deployment-id': 'current-build',
      'x-nextjs-postponed': '2',
      'x-nextjs-prerender': '1',
    });
    expect(openNext.fetch).not.toHaveBeenCalled();
    expect(clerk.authenticateRequest).not.toHaveBeenCalled();
  });
});

it.each([
  ['HEAD', '/studio?_rsc=1', {}],
  ['GET', '/studio?_rsc=1', { RSC: null }],
  ['GET', '/studio?_rsc=1', { RSC: '0' }],
  ['GET', '/studio?_rsc=1', { 'Next-Router-Prefetch': '2' }],
  ['GET', '/studio?_rsc=1', { 'Next-Router-Prefetch': null, 'Next-Router-Segment-Prefetch': null }],
  ['GET', '/studio?_rsc=1', { 'Next-Router-State-Tree': 'state' }],
  ['GET', '/studio?_rsc=1', { 'x-deployment-id': null }],
  ['GET', '/studio?_rsc=1', { 'Next-Router-Segment-Prefetch': '/_full' }],
  ['GET', '/studio?_rsc=1', { 'Next-Router-Segment-Prefetch': '/Studio/__PAGE__' }],
  ['GET', '/studio', {}],
  ['GET', '/studio?_rsc=', {}],
  ['GET', '/studio?_rsc=1&_rsc=2', {}],
  ['GET', '/studio/?_rsc=1&q=draft', {}],
  ['GET', '/search/?_rsc=1', {}],
  ['GET', '/studio/editorial/topic?_rsc=1', {}],
])('delegates %s %s with header changes %j to OpenNext', async (method, path, overrides) => {
  const headers = new Headers(segmentHeaders);
  for (const [name, value] of Object.entries(overrides)) {
    if (value === null) headers.delete(name);
    else headers.set(name, value);
  }
  const response = new Response('Next.js Flight response');
  openNext.fetch.mockResolvedValueOnce(response);

  expect(await request(path, { method, headers })).toBe(response);
  const [forwarded] = openNext.fetch.mock.lastCall;
  expect(forwarded.method).toBe(method);
  expect(forwarded.url).toBe(`https://example.com${path}`);
  expect(Object.fromEntries(forwarded.headers)).toEqual(Object.fromEntries(headers));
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

it.each([
  '/studio/editorial/topic', '/studio/certificates', '/studio/certificates/signature',
  '/studio/certificates/example', '/studio/users', '/api/media', '/api/studio/snomed-warmup',
])('streams POST %s through the binding and leaves redirects to the browser', async path => {
  const action = new Request(new URL(path, 'https://example.com'), {
    method: 'POST', headers: { 'x-deployment-id': 'current-build', 'Next-Action': 'publish' }, body: 'draft',
  });
  const redirect = Response.redirect('https://example.com/sign-in', 307);
  const fetch = jest.fn().mockResolvedValue(redirect);
  const getByName = jest.fn(() => ({ fetch }));
  expect(await worker.fetch(action, { STUDIO_ARTICLE: { getByName } }, {})).toBe(redirect);
  expect(getByName).toHaveBeenCalledWith(path);
  expect(fetch).toHaveBeenCalledWith(action, { redirect: 'manual' });
  expect(action.bodyUsed).toBe(false);
  expect(openNext.fetch).not.toHaveBeenCalled();
});

it('redirects only published media without a revision outside Studio', async () => {
  const path = `/api/media/topic/${'a'.repeat(64)}.png`;
  const response = await request(path);
  expect(response.status).toBe(302);
  expect(response.headers.get('location')).toBe(path.slice(4));
  expect(openNext.fetch).not.toHaveBeenCalled();

  const fetch = jest.fn();
  const getByName = jest.fn(() => ({ fetch }));
  for (const url of [path + '?revision=1', path + '?revision=', path.replace('topic', 'draft')]) {
    await worker.fetch(new Request(new URL(url, 'https://example.com')), { STUDIO_ARTICLE: { getByName } }, {});
    expect(getByName).toHaveBeenLastCalledWith(url.split('?')[0]);
  }
});

it.each(['/studio/concept/80622005', '/api/users', '/api/trending'])('routes %s independently of query strings', async path => {
  const getByName = jest.fn(() => ({ fetch: jest.fn() }));
  await worker.fetch(new Request(`https://example.com${path}?q=test`), { STUDIO_ARTICLE: { getByName } }, {});
  expect(getByName).toHaveBeenCalledWith(path);
});

it('checks the live build without invoking OpenNext or caching the result', async () => {
  const response = await request('/api/studio/version', { method: 'HEAD' });
  expect(response.status).toBe(204);
  expect(response.headers.get('x-nextjs-deployment-id')).toBe('current-build');
  expect(response.headers.get('cache-control')).toBe('no-store');
  expect(openNext.fetch).not.toHaveBeenCalled();
});

it.each(['/studio', '/studio/editorial/topic', '/studio/certificates', '/studio/users', '/api/media'])(
  'rejects stale and unversioned writes to %s before reading the body', async path => {
    for (const headers of [{ 'x-deployment-id': 'old-build' }, {}]) {
      const action = new Request(new URL(path, 'https://example.com'), { method: 'POST', headers, body: 'draft' });
      const response = await worker.fetch(action, {}, {});
      expect(response.status).toBe(409);
      expect(await response.text()).toContain('Reload the tab');
      expect(action.bodyUsed).toBe(false);
    }
    expect(openNext.fetch).not.toHaveBeenCalled();
  },
);

it('serves older navigation from the current build without forwarding to a version URL', async () => {
  await request('/studio/editorial/topic?revise=1&dpl=old-build', {
    headers: { 'x-deployment-id': 'old-build', RSC: '1', Cookie: 'viewer=example' },
  });
  const [next] = openNext.fetch.mock.lastCall;
  expect(next.url).toBe('https://example.com/studio/editorial/topic?revise=1');
  expect(next.headers.has('x-deployment-id')).toBe(false);
  expect(next.headers.get('cookie')).toBe('viewer=example');
  expect(next.headers.get('rsc')).toBe('1');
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
  expect(loadEditorialBatch).toHaveBeenCalledWith({ userId: 'user_sam', roles: ['author'] }, null, '', false, {
    revision: null, differential: false, preferSnapshot: false, skip: new Set(),
  }, undefined);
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

it('serves the published document and binary Flight variants from the same asset', async () => {
  const path = '/articles/topic';
  const page = packPage({ html: ['<article>ไทย\n', 0, '</article>'], flight: ['\x00ÿ'], '/_tree': ['ÿ\x00'] });
  assets.fetch.mockImplementation(() => Promise.resolve(new Response(page)));
  expect(await (await request(path + '/?share=1')).text()).toBe('<article>ไทย\ncurrent-build</article>');
  expect((await request(path, { method: 'HEAD' })).body).toBeNull();
  const flight = await request(path, { headers: { RSC: '1' } });
  expect(flight.headers.get('content-type')).toBe('text/x-component');
  expect(new Uint8Array(await flight.arrayBuffer())).toEqual(Uint8Array.of(0, 255));
  const tree = await request(path, { headers: segmentHeaders });
  expect(new Uint8Array(await tree.arrayBuffer())).toEqual(Uint8Array.of(255, 0));
  expect((await request(path, { headers: { ...segmentHeaders, 'Next-Router-Segment-Prefetch': '/missing' } })).status).toBe(204);
  for (const [url] of assets.fetch.mock.calls) expect(url.pathname).toBe('/cdn-cgi/library/articles/topic.jsonl');
  expect(openNext.fetch).not.toHaveBeenCalled();
});

it('preserves Next redirects and 404s when a library asset is missing', async () => {
  assets.fetch.mockResolvedValue(new Response(null, { status: 404 }));
  openNext.fetch.mockResolvedValue(Response.redirect('https://example.com/articles/new', 308));
  expect((await request('/articles/old')).status).toBe(308);
});
