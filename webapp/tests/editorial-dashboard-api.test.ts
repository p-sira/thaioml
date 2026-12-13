/** @jest-environment node */
import { indexVersion } from '@/lib/editorial-index';
import { loadEditorialBatch } from '@/lib/editorial-dashboard';
import { githubQuery } from '@/lib/github-query';
import { editorialActor } from '@/lib/editorial-access';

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
const article = { path: 'editorial/sample.md', data: { active_author: 'user_someoneelse' } };
const indexed = {
  visibility: 'PRIVATE',
  ref: { name: 'editorial' },
  object: { oid: tree },
  manifest: { text: JSON.stringify({ version: indexVersion, tree, count: 1, shards: [shard], dashboard }), isTruncated: false },
  shard: { oid: shard, text: JSON.stringify([article]), isTruncated: false },
  dashboard: { oid: dashboard },
};

afterEach(() => {
  jest.restoreAllMocks();
  query.mockReset();
});

it.each(['editor', 'admin', 'editor_in_chief'])('streams the private dashboard for an %s with one GitHub blob request', async role => {
  query.mockResolvedValueOnce(indexed);
  const snapshot = Response.json({ articles: [article], collections: [], hubs: [], nextCursor: null });
  const read = jest.spyOn(globalThis, 'fetch').mockResolvedValueOnce(snapshot);
  const result = await loadEditorialBatch({ userId: 'user_viewer', roles: [role] }, null);
  expect(result).toEqual({ dashboard: snapshot.body });
  expect(read).toHaveBeenCalledTimes(1);
  expect(read).toHaveBeenCalledWith(`https://api.github.com/repos/example/editorial/git/blobs/${dashboard}`,
    expect.objectContaining({ redirect: 'error', cache: 'no-store' }));
  expect(query).toHaveBeenCalledTimes(1);
});

it.each([
  { role: 'division_editor', metadata: { editorialDivisions: ['Medical Microbiology'] }, data: { editorial_division: ['microbiology'] }, other: { specialty: ['Microbiology'], editorial_section: ['Microbiology'] } },
  { role: 'section_editor', metadata: { editorialSections: ['Bacteria'] }, data: { editorial_section: '  bacteria  ' }, other: { parents: ['409822003'], editorial_division: ['Bacteria'] } },
])('filters the private index to explicit labels for $role, even with a legacy role', async ({ role, metadata, data, other }) => {
  const match = { ...article, data };
  const unrelated = { path: 'editorial/other.md', data: other };
  query.mockResolvedValueOnce({
    ...indexed,
    manifest: { text: JSON.stringify({ version: indexVersion, tree, count: 2, shards: [shard], dashboard, assignedDashboards: {} }) },
    shard: { oid: shard, text: JSON.stringify([match, unrelated]) },
  });
  const read = jest.spyOn(globalThis, 'fetch');
  const actor = editorialActor('user_viewer', { roles: ['editor', role, 'author'], ...metadata });
  expect(await loadEditorialBatch(actor, null)).toEqual({ articles: [match], collections: [], hubs: [], nextCursor: null });
  expect(query.mock.calls[0][3]).toEqual(expect.objectContaining({ includeDashboard: false }));
  expect(read).not.toHaveBeenCalled();
});

it('filters the shard for an author even if GitHub returns a dashboard pointer', async () => {
  query.mockResolvedValueOnce(indexed);
  const read = jest.spyOn(globalThis, 'fetch');
  expect(await loadEditorialBatch({ userId: 'user_viewer', roles: ['author'] }, null))
    .toEqual({ articles: [], collections: [], hubs: [], nextCursor: null });
  expect(query.mock.calls[0][3]).toEqual(expect.objectContaining({
    includeDashboard: true,
    dashboard: 'refs/heads/editorial:index/assigned/user_viewer/1.json',
  }));
  expect(read).not.toHaveBeenCalled();
});

it('streams the verified snapshot for the current viewer and role combination', async () => {
  const oid = 'd'.repeat(40);
  query.mockResolvedValueOnce({
    ...indexed,
    manifest: {
      ...indexed.manifest,
      text: JSON.stringify({ ...JSON.parse(indexed.manifest.text), assignedDashboards: { user_viewer: { 5: oid } } }),
    },
    dashboard: { oid },
  });
  const snapshot = Response.json({ articles: [], collections: [], hubs: [], nextCursor: null });
  const read = jest.spyOn(globalThis, 'fetch').mockResolvedValueOnce(snapshot);
  expect(await loadEditorialBatch({ userId: 'user_viewer', roles: ['author', 'reviewer'] }, null))
    .toEqual({ dashboard: snapshot.body });
  expect(query.mock.calls[0][3]).toEqual(expect.objectContaining({
    dashboard: 'refs/heads/editorial:index/assigned/user_viewer/5.json',
  }));
  expect(read).toHaveBeenCalledTimes(1);
});

it('returns a complete empty dashboard when a current index has no snapshot for the viewer’s roles', async () => {
  query.mockResolvedValueOnce({
    ...indexed,
    manifest: {
      ...indexed.manifest,
      text: JSON.stringify({ ...JSON.parse(indexed.manifest.text), assignedDashboards: { user_viewer: { 1: dashboard } } }),
    },
    dashboard: null,
  });
  const read = jest.spyOn(globalThis, 'fetch');
  expect(await loadEditorialBatch({ userId: 'user_viewer', roles: ['reviewer'] }, null))
    .toEqual({ articles: [], collections: [], hubs: [], nextCursor: null });
  expect(read).not.toHaveBeenCalled();
  expect(query).toHaveBeenCalledTimes(1);
});

it('falls back to the first verified shard when the dashboard SHA differs', async () => {
  query.mockResolvedValueOnce({ ...indexed, dashboard: { oid: 'd'.repeat(40) } });
  const read = jest.spyOn(globalThis, 'fetch');
  expect(await loadEditorialBatch({ userId: 'user_viewer', roles: ['editor'] }, null))
    .toEqual({ articles: [article], collections: [], hubs: [], nextCursor: null });
  expect(read).not.toHaveBeenCalled();
});

it('falls back to the first verified shard when the dashboard blob is unavailable', async () => {
  query.mockResolvedValueOnce(indexed);
  jest.spyOn(globalThis, 'fetch').mockResolvedValueOnce(new Response(null, { status: 404 }));
  expect(await loadEditorialBatch({ userId: 'user_viewer', roles: ['editor'] }, null))
    .toEqual({ articles: [article], collections: [], hubs: [], nextCursor: null });
  expect(query).toHaveBeenCalledTimes(1);
});

it('requests an index refresh instead of searching obsolete alias metadata', async () => {
  query.mockResolvedValueOnce({
    ...indexed,
    manifest: { text: JSON.stringify({ version: 3, tree, count: 1, shards: [shard] }) },
  });
  expect(await loadEditorialBatch({ userId: 'user_viewer', roles: ['author'] }, null, 'alias'))
    .toEqual({ refreshing: true });
  expect(query).toHaveBeenCalledTimes(1);
});

it('skips unrelated shards for a search and authorizes the selected shard', async () => {
  const { editorialSearchFilter } = await import('@/lib/editorial-search');
  const match = { ...article, path: 'editorial/gram-stain.md', data: { title: 'Gram stain', active_author: 'user_viewer' } };
  const selected = 'e'.repeat(40);
  query.mockResolvedValueOnce({
    ...indexed,
    manifest: { text: JSON.stringify({
      version: indexVersion, tree, count: 22, shards: [shard, selected],
      search: [editorialSearchFilter(['unrelated']), editorialSearchFilter(['gram-stain'])],
    }) },
  }).mockResolvedValueOnce({ shard: { oid: selected, text: JSON.stringify([match, article]), isTruncated: false } });
  expect(await loadEditorialBatch({ userId: 'user_viewer', roles: ['author'] }, null, 'gram stain'))
    .toEqual({ articles: [match], collections: [], hubs: [], nextCursor: null });
  expect(query).toHaveBeenCalledTimes(2);
  expect(query.mock.calls[1][3]).toEqual({ oid: selected });
});

it('streams only scoped and assigned snapshots permitted by current Clerk metadata', async () => {
  const unrelated = 'e'.repeat(40);
  const assigned = 'd'.repeat(40);
  query.mockResolvedValueOnce({
    ...indexed,
    manifest: { text: JSON.stringify({
      version: indexVersion, tree, count: 1, shards: [shard],
      scopedDashboards: { editorial_division: { microbiology: dashboard, genetics: unrelated }, editorial_section: {} },
      assignedDashboards: { user_viewer: { 1: assigned, 4: unrelated } },
    }) },
  });
  const part = { articles: [article], hubs: [], nextCursor: null };
  const read = jest.spyOn(globalThis, 'fetch').mockResolvedValueOnce(Response.json(part)).mockResolvedValueOnce(Response.json(part));
  const actor = editorialActor('user_viewer', { roles: ['division_editor', 'author'], editorialDivisions: ['Medical Microbiology'] });
  const result = await loadEditorialBatch(actor, null);
  expect(result && 'dashboard' in result && await new Response(result.dashboard).json()).toEqual([part, part]);
  expect(read.mock.calls.map(([url]) => String(url).split('/').pop())).toEqual([dashboard, assigned]);
});
