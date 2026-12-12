/** @jest-environment node */
import { loadEditorialBatch } from '@/lib/editorial-dashboard';
import { githubQuery } from '@/lib/github-query';

jest.mock('@/lib/github-query', () => ({ ...jest.requireActual('@/lib/github-query'), githubQuery: jest.fn() }));
jest.mock('@/lib/github-config', () => ({
  editorialBranch: 'editorial',
  getEditorialRepository: () => ({ owner: 'example', repo: 'editorial' }),
  githubToken: () => 'test-token',
}));

const query = jest.mocked(githubQuery);
const tree = 'a'.repeat(40);
const shard = 'b'.repeat(40);
const dashboard = 'c'.repeat(40);
const article = { path: 'webapp/content/docs/editorial/sample.md', data: { active_author: 'someone-else' } };
const indexed = {
  visibility: 'PRIVATE',
  ref: { name: 'editorial' },
  object: { oid: tree },
  manifest: { text: JSON.stringify({ version: 1, tree, count: 1, shards: [shard], dashboard }), isTruncated: false },
  shard: { oid: shard, text: JSON.stringify([article]), isTruncated: false },
  dashboard: { oid: dashboard },
};

afterEach(() => {
  jest.restoreAllMocks();
  query.mockReset();
});

it.each(['editor', 'admin'])('streams the private dashboard for an %s with one GitHub blob request', async role => {
  query.mockResolvedValueOnce(indexed);
  const snapshot = Response.json({ articles: [article], collections: [], hubs: [], nextCursor: null });
  const read = jest.spyOn(globalThis, 'fetch').mockResolvedValueOnce(snapshot);
  const result = await loadEditorialBatch({ username: 'viewer', roles: [role] }, null);
  expect(result).toEqual({ dashboard: snapshot.body });
  expect(read).toHaveBeenCalledTimes(1);
  expect(read).toHaveBeenCalledWith(`https://api.github.com/repos/example/editorial/git/blobs/${dashboard}`,
    expect.objectContaining({ redirect: 'error', cache: 'no-store' }));
  expect(query).toHaveBeenCalledTimes(1);
});

it('filters the shard for an author even if GitHub returns a dashboard pointer', async () => {
  query.mockResolvedValueOnce(indexed);
  const read = jest.spyOn(globalThis, 'fetch');
  expect(await loadEditorialBatch({ username: 'viewer', roles: ['author'] }, null))
    .toEqual({ articles: [], collections: [], hubs: [], nextCursor: null });
  expect(query.mock.calls[0][3]).toEqual(expect.objectContaining({ includeDashboard: false }));
  expect(read).not.toHaveBeenCalled();
});

it('falls back to the first verified shard when the dashboard SHA differs', async () => {
  query.mockResolvedValueOnce({ ...indexed, dashboard: { oid: 'd'.repeat(40) } });
  const read = jest.spyOn(globalThis, 'fetch');
  expect(await loadEditorialBatch({ username: 'viewer', roles: ['editor'] }, null))
    .toEqual({ articles: [article], collections: [], hubs: [], nextCursor: null });
  expect(read).not.toHaveBeenCalled();
});

it('falls back to the first verified shard when the dashboard blob is unavailable', async () => {
  query.mockResolvedValueOnce(indexed);
  jest.spyOn(globalThis, 'fetch').mockResolvedValueOnce(new Response(null, { status: 404 }));
  expect(await loadEditorialBatch({ username: 'viewer', roles: ['editor'] }, null))
    .toEqual({ articles: [article], collections: [], hubs: [], nextCursor: null });
  expect(query).toHaveBeenCalledTimes(1);
});
