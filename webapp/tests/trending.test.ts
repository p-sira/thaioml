/** @jest-environment node */

jest.mock('@/lib/source', () => ({
  source: {
    getPages: () => [
      { url: '/articles/alpha', data: { title: 'Alpha' } },
      { url: '/articles/beta', data: { title: 'Beta' } },
      { url: '/articles/gamma', data: { title: 'Gamma' } },
      { url: '/articles/delta', data: { title: 'Delta' } },
      { url: '/articles/epsilon', data: { title: 'Epsilon' } },
      { url: '/articles/zeta', data: { title: 'Zeta' } },
      { url: '/guidelines/alpha', data: { title: 'Guideline' } },
    ],
  },
}));

const fetchMock = jest.fn();
const originalEnv = process.env;
const originalFetch = global.fetch;

beforeEach(() => {
  jest.resetModules();
  process.env = {
    ...originalEnv,
    POSTHOG_PROJECT_ID: '123',
    POSTHOG_PERSONAL_API_KEY: 'test-key',
    POSTHOG_QUERY_HOST: 'https://us.posthog.com',
    POSTHOG_ARTICLE_HOST: 'thaioml.org',
  };
  fetchMock.mockReset();
  global.fetch = fetchMock;
});

afterEach(() => {
  process.env = originalEnv;
  global.fetch = originalFetch;
  jest.restoreAllMocks();
});

function respond(rows: unknown[]) {
  fetchMock.mockResolvedValue(Response.json({ results: rows }));
}

test('ranks current-week article views, combines trailing slashes and caches the result', async () => {
  respond([
    ['/articles/alpha', 3, 100],
    ['/articles/alpha/', 5, 0],
    ['/articles/beta', 7, 0],
    ['/articles/gamma', 6, 200],
    ['/articles/delta', 5, 500],
    ['/articles/epsilon', 4, 0],
    ['/articles/zeta', 3, 0],
    ['/articles/deleted', 1000, 0],
    ['/guidelines/alpha', 1000, 0],
  ]);
  const { GET } = await import('@/app/api/trending/route');
  const expected = [
    { url: '/articles/alpha', title: 'Alpha' },
    { url: '/articles/beta', title: 'Beta' },
    { url: '/articles/gamma', title: 'Gamma' },
    { url: '/articles/delta', title: 'Delta' },
    { url: '/articles/epsilon', title: 'Epsilon' },
  ];
  expect(await (await GET()).json()).toEqual(expected);
  expect(await (await GET()).json()).toEqual(expected);
  expect(fetchMock).toHaveBeenCalledTimes(1);
  const [url, request] = fetchMock.mock.calls[0];
  expect(String(url)).toBe('https://us.posthog.com/api/projects/123/query/');
  expect(request.headers.Authorization).toBe('Bearer test-key');
  expect(request.redirect).toBe("manual");
  expect(JSON.parse(request.body).query.query).toContain("properties.$host = 'thaioml.org'");
});

test('falls back to the preceding week when no published article has recent activity', async () => {
  respond([
    ['/articles/alpha', 0, 4],
    ['/articles/beta', 0, 9],
    ['/articles/deleted', 100, 0],
  ]);
  const { GET } = await import('@/app/api/trending/route');
  expect(await (await GET()).json()).toEqual([
    { url: '/articles/beta', title: 'Beta' },
    { url: '/articles/alpha', title: 'Alpha' },
  ]);
});

test('fills a sparse current week with distinct articles from the preceding week', async () => {
  respond([
    ['/articles/alpha', 1, 200],
    ['/articles/beta', 0, 100],
    ['/articles/gamma', 0, 50],
    ['/articles/delta', 0, 10],
  ]);
  const { GET } = await import('@/app/api/trending/route');
  expect(await (await GET()).json()).toEqual([
    { url: '/articles/alpha', title: 'Alpha' },
    { url: '/articles/beta', title: 'Beta' },
    { url: '/articles/gamma', title: 'Gamma' },
    { url: '/articles/delta', title: 'Delta' },
  ]);
});

test('returns no trending articles when both weeks are empty', async () => {
  respond([]);
  const { GET } = await import('@/app/api/trending/route');
  expect(await (await GET()).json()).toEqual([]);
});

test('does not query PostHog when credentials are missing', async () => {
  delete process.env.POSTHOG_PERSONAL_API_KEY;
  const { GET } = await import('@/app/api/trending/route');
  expect(await (await GET()).json()).toEqual([]);
  expect(fetchMock).not.toHaveBeenCalled();
});

test('returns an empty, uncached response on failure and can recover', async () => {
  jest.spyOn(console, 'error').mockImplementation(() => {});
  fetchMock.mockResolvedValueOnce(new Response(null, { status: 401 }));
  const { GET } = await import('@/app/api/trending/route');
  const response = await GET();
  expect(response.status).toBe(503);
  expect(response.headers.get('Cache-Control')).toBe('no-store');
  expect(await response.json()).toEqual([]);
  respond([['/articles/gamma', 1, 0]]);
  expect(await (await GET()).json()).toEqual([{ url: '/articles/gamma', title: 'Gamma' }]);
});

test.each([
  ['Private project requires query:read', 'missing query:read scope'],
  ['API key does not have access to the requested project: ID 123.', 'API key project mismatch'],
  ['Other private provider detail', 'unclassified refusal'],
])('distinguishes PostHog denials without logging provider details (%s)', async (detail, reason) => {
  const log = jest.spyOn(console, 'error').mockImplementation(() => {});
  fetchMock.mockResolvedValueOnce(Response.json({ detail }, { status: 403 }));
  const { GET } = await import('@/app/api/trending/route');
  expect((await GET()).status).toBe(503);
  expect(log).toHaveBeenCalledWith(expect.any(String), `PostHog query returned HTTP 403 (${reason})`);
});
