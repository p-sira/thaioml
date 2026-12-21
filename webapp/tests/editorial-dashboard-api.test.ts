/** @jest-environment node */
import { indexVersion } from '@/lib/editorial-index';
import { loadEditorialBatch } from '@/lib/editorial-dashboard';
import { githubQuery } from '@/lib/github-query';
import { editorialActor } from '@/lib/editorial-access';

jest.mock('@/lib/github-query', () => ({ ...jest.requireActual('@/lib/github-query'), githubQuery: jest.fn() }));
jest.mock('../public/studio-articles.json', () => [
  { path: 'articles/renamed.md', data: { title: 'Original title', synonyms: ['Original alias'], review_status: 'published' } },
]);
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
  manifest: { oid: 'f'.repeat(40), text: JSON.stringify({ version: indexVersion, tree, count: 1, shards: [shard], dashboard }), isTruncated: false },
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
  expect(result).toMatchObject({ dashboard: snapshot.body });
  expect(read).toHaveBeenCalledTimes(1);
  expect(read).toHaveBeenCalledWith(`https://api.github.com/repos/example/editorial/git/blobs/${dashboard}`,
    expect.objectContaining({ redirect: 'manual', cache: 'no-store' }));
  expect(query).toHaveBeenCalledTimes(1);
});

it('returns only current changes when the editor-in-chief has the matching snapshot', async () => {
  const { studioArticles } = await import('@/lib/studio-articles');
  const nextTree = 'e'.repeat(40);
  const updated = { ...article, data: { ...article.data, title: 'Updated' } };
  const removed = 'editorial/removed.md';
  query.mockResolvedValueOnce(indexed).mockResolvedValueOnce({
    ...indexed, object: { oid: nextTree },
    manifest: { ...indexed.manifest, text: JSON.stringify({
      ...JSON.parse(indexed.manifest.text), delta: { tree: nextTree, removed: [removed], entries: [updated] },
    }) },
  });
  const snapshot = { articles: [article], collections: [], hubs: [], nextCursor: null };
  const read = jest.spyOn(globalThis, 'fetch').mockResolvedValueOnce(Response.json(snapshot));
  const viewer = async () => ({ id: 'user_viewer', publicMetadata: { roles: ['editor_in_chief'] } });
  const url = 'https://example.org/api/studio/articles';
  const initial = await studioArticles(new Request(url), viewer);
  expect(initial.headers.get('X-Studio-Dashboard-Blob')).toBe(dashboard);
  expect(await initial.json()).toEqual(snapshot);

  const response = await studioArticles(new Request(url, { headers: {
    'X-Studio-Dashboard-Blob': dashboard,
    'X-Studio-Revision': initial.headers.get('X-Studio-Revision')!,
  } }), viewer);
  expect(response.headers.get('Cache-Control')).toBe('private, no-store');
  expect(await response.json()).toEqual({ patch: { articles: [updated], collections: [], removed: [removed] } });
  expect(query).toHaveBeenCalledTimes(2);
  expect(read).toHaveBeenCalledTimes(1);
});

it.each([
  ['editor_in_chief', undefined, dashboard, 'e'.repeat(40)],
  ['section_editor', dashboard, dashboard, 'e'.repeat(40)],
  ['editor_in_chief', dashboard, 'd'.repeat(40), 'e'.repeat(40)],
  ['editor_in_chief', dashboard, dashboard, 'd'.repeat(40)],
] as const)('skips the dashboard patch for role %s, cached blob %s, current blob %s, delta tree %s',
  async (role, dashboardBlob, oid, deltaTree) => {
    query.mockResolvedValueOnce(indexed).mockResolvedValueOnce({
      ...indexed, object: { oid: 'e'.repeat(40) }, dashboard: { oid },
      manifest: { ...indexed.manifest, text: JSON.stringify({
        ...JSON.parse(indexed.manifest.text), delta: { tree: deltaTree, removed: [], entries: [article] },
      }) },
    });
    const read = jest.spyOn(globalThis, 'fetch');
    const actor = { userId: 'user_viewer', roles: [role] };
    const initial = await loadEditorialBatch(actor, null, '', true);
    if (!initial || !('revision' in initial)) throw new Error('Missing revision');
    const result = await loadEditorialBatch(actor, null, '', false, {
      revision: initial.revision, differential: false, skip: new Set(), dashboardBlob,
    });
    expect(result).not.toHaveProperty('patch');
    expect(read).not.toHaveBeenCalled();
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
  expect(await loadEditorialBatch(actor, null)).toMatchObject({ articles: [match], collections: [], hubs: [], nextCursor: null });
  expect(query.mock.calls[0][3]).toEqual(expect.objectContaining({ includeDashboard: false }));
  expect(read).not.toHaveBeenCalled();
});

it('filters the shard for an author even if GitHub returns a dashboard pointer', async () => {
  query.mockResolvedValueOnce(indexed);
  const read = jest.spyOn(globalThis, 'fetch');
  expect(await loadEditorialBatch({ userId: 'user_viewer', roles: ['author'] }, null))
    .toMatchObject({ articles: [], collections: [], hubs: [], nextCursor: null });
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
    .toMatchObject({ dashboard: snapshot.body });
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
    .toMatchObject({ articles: [], collections: [], hubs: [], nextCursor: null });
  expect(read).not.toHaveBeenCalled();
  expect(query).toHaveBeenCalledTimes(1);
});

it.each([false, true])('visits only accessible shards when snapshots are missing (scoped editor: %s)', async scoped => {
  const actor = editorialActor('user_viewer', { roles: scoped ? ['reviewer', 'section_editor'] : ['reviewer'], editorialSections: ['Bacteria'] });
  const assigned = { ...article, data: { assigned_reviewers: ['user_viewer'] } };
  const inScope = { path: 'editorial/section.md', data: { editorial_section: 'Bacteria' } };
  const shards = [shard, 'd'.repeat(40), 'e'.repeat(40), '9'.repeat(40)];
  const access = (assignments = {}, sections: string[] = []) => ({ assignments, sections, divisions: [] });
  const result = { ...indexed, dashboard: null, manifest: { ...indexed.manifest, text: JSON.stringify({
    version: indexVersion, tree, count: 61, shards,
    shardAccess: [access(), access({ user_viewer: 4 }), access({ user_viewer: 2 }), access({}, ['bacteria'])],
  }) } };
  const entries = [assigned, ...Array.from({ length: 19 }, (_, i) => ({ ...article, path: `editorial/other-${i}.md` }))];
  query.mockResolvedValueOnce(result).mockResolvedValueOnce({ shard: { ...indexed.shard, oid: shards[1], text: JSON.stringify(entries) } });
  const first = await loadEditorialBatch(actor, null);
  expect(first).toMatchObject({ articles: [assigned], shardOffset: 20, nextCursor: scoped ? { tree, offset: 60 } : null });
  expect(query.mock.calls[1][3]).toEqual({ oid: shards[1] });

  if (scoped) {
    query.mockResolvedValueOnce({ ...result, shard: { ...indexed.shard, oid: shards[3], text: JSON.stringify([inScope]) } });
    expect(await loadEditorialBatch(actor, { tree, offset: 60 })).toMatchObject({ articles: [inScope], shardOffset: 60, nextCursor: null });
  }
  expect(query).toHaveBeenCalledTimes(scoped ? 3 : 2);
});

it('loads changed assignments and skips unrelated base shards during a matching delta', async () => {
  const nextTree = 'd'.repeat(40);
  const assigned = { ...article, data: { assigned_reviewers: ['user_viewer'] } };
  query.mockResolvedValueOnce({ ...indexed, object: { oid: nextTree }, manifest: { ...indexed.manifest, text: JSON.stringify({
    version: indexVersion, tree, count: 1, shards: [shard],
    shardAccess: [{ assignments: { user_viewer: 2 }, divisions: [], sections: [] }],
    delta: { tree: nextTree, removed: [], entries: [assigned] },
  }) } });
  expect(await loadEditorialBatch({ userId: 'user_viewer', roles: ['reviewer'] }, null))
    .toMatchObject({ articles: [assigned], nextCursor: null });
  expect(query).toHaveBeenCalledTimes(1);
});

it('uses a rebuilt assignment snapshot after a revision change with a complete shard cache', async () => {
  const actor = { userId: 'user_viewer', roles: ['reviewer'] };
  const assigned = { ...article, data: { assigned_reviewers: ['user_viewer'] } };
  const manifest = { version: indexVersion, tree, count: 1, shards: [shard] };
  query.mockResolvedValueOnce({ ...indexed, manifest: { ...indexed.manifest, text: JSON.stringify(manifest) },
    shard: { ...indexed.shard, text: JSON.stringify([assigned]) }, dashboard: null });
  const before = await loadEditorialBatch(actor, null);
  if (!before || !('revision' in before)) throw new Error('Missing revision');
  query.mockResolvedValueOnce({ ...indexed, manifest: { oid: 'd'.repeat(40), isTruncated: false,
    text: JSON.stringify({ ...manifest, assignedDashboards: { user_viewer: { 4: dashboard } } }) } });
  const snapshot = Response.json({ articles: [assigned], hubs: [], nextCursor: null });
  jest.spyOn(globalThis, 'fetch').mockResolvedValueOnce(snapshot);

  expect(await loadEditorialBatch(actor, null, '', false, { revision: before.revision, differential: true, skip: new Set() }))
    .toMatchObject({ dashboard: snapshot.body });
  expect(query).toHaveBeenCalledTimes(2);
});

it('falls back to the first verified shard when the dashboard SHA differs', async () => {
  query.mockResolvedValueOnce({ ...indexed, dashboard: { oid: 'd'.repeat(40) } });
  const read = jest.spyOn(globalThis, 'fetch');
  expect(await loadEditorialBatch({ userId: 'user_viewer', roles: ['editor'] }, null))
    .toMatchObject({ articles: [article], collections: [], hubs: [], nextCursor: null });
  expect(read).not.toHaveBeenCalled();
});

it('falls back to the first verified shard when the dashboard blob is unavailable', async () => {
  query.mockResolvedValueOnce(indexed);
  jest.spyOn(globalThis, 'fetch').mockResolvedValueOnce(new Response(null, { status: 404 }));
  expect(await loadEditorialBatch({ userId: 'user_viewer', roles: ['editor'] }, null))
    .toMatchObject({ articles: [article], collections: [], hubs: [], nextCursor: null });
  expect(query).toHaveBeenCalledTimes(1);
});

const treeEntry = (name: string, oid: string) => ({ name, oid, type: 'blob', mode: 0o100644 });
const blob = (title: string, active_author = 'user_viewer', synonyms: string[] = []) => ({
  text: `---\ntitle: ${title}\nactive_author: ${active_author}\nsynonyms: ${JSON.stringify(synonyms)}\n---\n`, isTruncated: false,
});

it('searches current draft metadata when the index has an obsolete schema', async () => {
  query.mockResolvedValueOnce({
    ...indexed,
    manifest: { text: JSON.stringify({ version: 3, tree, count: 1, shards: [shard] }) },
  }).mockResolvedValueOnce({ current: { oid: tree, entries: [treeEntry('sample.md', shard)] } })
    .mockResolvedValueOnce({ a0: blob('Current title', 'user_viewer', ['alias']) });
  expect(await loadEditorialBatch({ userId: 'user_viewer', roles: ['author'] }, null, 'alias'))
    .toMatchObject({ articles: [{ path: article.path, data: { title: 'Current title', synonyms: ['alias'] } }], nextCursor: null });
  expect(query).toHaveBeenCalledTimes(3);
});

it('searches unchanged drafts during publication without returning the removed draft', async () => {
  const { studioArticles } = await import('@/lib/studio-articles');
  const nextTree = 'e'.repeat(40);
  const removed = { path: 'editorial/abscess.md', data: { title: 'Mastitis abscess' } };
  const kept = { path: 'editorial/mastitis.md', data: { title: 'Mastitis' } };
  const oldFiles = [treeEntry('abscess.md', '1'.repeat(40)), treeEntry('mastitis.md', '2'.repeat(40))];
  query.mockResolvedValueOnce({ ...indexed, object: { oid: nextTree }, manifest: { ...indexed.manifest,
    text: JSON.stringify({ version: indexVersion, tree, count: 2, shards: [shard] }),
  } }).mockResolvedValueOnce({ current: { oid: nextTree, entries: [oldFiles[1]] }, prior: { oid: tree, entries: oldFiles } })
    .mockResolvedValueOnce({ shard: { oid: shard, text: JSON.stringify([removed, kept]), isTruncated: false } });
  const response = await studioArticles(new Request('https://example.com/api/studio/articles?q=mastitis'),
    async () => ({ id: 'user_viewer', publicMetadata: { roles: ['editor'] } }));
  expect(response.status).toBe(200);
  expect(await response.json()).toMatchObject({ articles: [kept], nextCursor: null });
  expect(response.headers.get('X-Studio-Shard')).toBeNull();
  expect(response.headers.get('Cache-Control')).toBe('private, no-store');
});

it('uses the atomic publication delta for search and browsing without fetching either full tree', async () => {
  const nextTree = 'e'.repeat(40);
  const removed = { path: 'editorial/abscess.md', data: { title: 'Mastitis abscess' } };
  const kept = { path: 'editorial/mastitis.md', data: { title: 'Mastitis' } };
  const data = { ...indexed, object: { oid: nextTree }, manifest: { ...indexed.manifest,
    text: JSON.stringify({ version: indexVersion, tree, count: 2, shards: [shard], dashboard,
      delta: { tree: nextTree, removed: [removed.path], entries: [] } }),
  }, shard: { oid: shard, text: JSON.stringify([removed, kept]), isTruncated: false } };
  const actor = { userId: 'user_viewer', roles: ['editor'] };
  query.mockResolvedValueOnce(data).mockResolvedValueOnce({ shard: data.shard });
  expect(await loadEditorialBatch(actor, null, 'mastitis')).toMatchObject({ articles: [kept], nextCursor: null });
  expect(query).toHaveBeenCalledTimes(2);
  query.mockClear();
  query.mockResolvedValueOnce(data);
  expect(await loadEditorialBatch(actor, null)).toMatchObject({ articles: [kept], nextCursor: null });
  expect(query).toHaveBeenCalledTimes(1);
});

it('applies current delta entries before stale shards and rechecks assignment access', async () => {
  const nextTree = 'e'.repeat(40);
  const revoked = { path: 'editorial/revoked.md', data: { title: 'Mastitis', active_author: 'user_viewer' } };
  const updated = { path: 'editorial/updated.md', data: { title: 'New title', synonyms: ['Mastitis'], active_author: 'user_viewer' } };
  const added = { path: 'editorial/new.md', data: { title: 'New Mastitis', active_author: 'user_viewer' } };
  const kept = { path: article.path, data: { title: 'Mastitis', active_author: 'user_viewer' } };
  const oldEntries = [revoked, { ...updated, data: { title: 'Old title', active_author: 'user_other' } }, kept];
  const data = { ...indexed, object: { oid: nextTree }, manifest: { ...indexed.manifest,
    text: JSON.stringify({ version: indexVersion, tree, count: 3, shards: [shard],
      delta: { tree: nextTree, removed: [], entries: [updated, added, { ...revoked, data: { ...revoked.data, active_author: 'user_other' } }] } }),
  } };
  const actor = { userId: 'user_viewer', roles: ['author'] };
  query.mockResolvedValueOnce(data);
  const first = await loadEditorialBatch(actor, null, 'mastitis');
  expect(first).toMatchObject({ articles: [updated, added], nextCursor: { tree: nextTree, offset: 20 } });
  expect(query).toHaveBeenCalledTimes(1);
  if (!first || !('articles' in first) || !('revision' in first)) throw new Error('Missing batch');
  query.mockResolvedValueOnce(data).mockResolvedValueOnce({ shard: { oid: shard, text: JSON.stringify(oldEntries), isTruncated: false } });
  const second = await loadEditorialBatch(actor, first.nextCursor, 'mastitis', false, { revision: first.revision, differential: false, skip: new Set([0]) });
  expect(second).toMatchObject({ articles: [kept], nextCursor: null });
  expect(second).not.toHaveProperty('shard');
  expect(query).toHaveBeenCalledTimes(3);
});

it('includes new aliases and assignments, never exposes stale assignments, and paginates unchanged matches', async () => {
  const { editorialSearchFilter } = await import('@/lib/editorial-search');
  const nextTree = 'e'.repeat(40);
  const previous = [treeEntry('changed.md', '1'.repeat(40)), treeEntry('kept.md', '2'.repeat(40)), treeEntry('revoked.md', '3'.repeat(40))];
  const files = [treeEntry('changed.md', '4'.repeat(40)), previous[1], treeEntry('new.md', '5'.repeat(40)), treeEntry('revoked.md', '6'.repeat(40))];
  const kept = { path: 'editorial/kept.md', data: { title: 'Mastitis', active_author: 'user_viewer' } };
  const old = { ...indexed, object: { oid: nextTree }, manifest: { ...indexed.manifest, text: JSON.stringify({
    version: indexVersion, tree, count: 3, shards: [shard], search: [editorialSearchFilter(['Mastitis'])],
  }) } };
  const trees = { current: { oid: nextTree, entries: files }, prior: { oid: tree, entries: previous } };
  const actor = { userId: 'user_viewer', roles: ['author'] };
  query.mockResolvedValueOnce(old).mockResolvedValueOnce(trees).mockResolvedValueOnce({
    a0: blob('Changed', 'user_viewer', ['Mastitis']), a1: blob('New Mastitis'), a2: blob('Confidential', 'user_other'),
  });
  const first = await loadEditorialBatch(actor, null, 'mastitis');
  expect(first).toMatchObject({ articles: [
    { path: 'editorial/changed.md', data: { title: 'Changed', synonyms: ['Mastitis'] } },
    { path: 'editorial/new.md', data: { title: 'New Mastitis' } },
  ], nextCursor: { tree: nextTree, offset: 20 } });
  if (!first || !('articles' in first) || !('revision' in first)) throw new Error('Missing batch');
  query.mockResolvedValueOnce(old).mockResolvedValueOnce(trees).mockResolvedValueOnce({ shard: { oid: shard, isTruncated: false,
    text: JSON.stringify([{ path: 'editorial/changed.md', data: { title: 'Old', active_author: 'user_other' } }, kept,
      { path: 'editorial/revoked.md', data: { title: 'Confidential Mastitis', active_author: 'user_viewer' } }]),
  } });
  const second = await loadEditorialBatch(actor, first.nextCursor, 'mastitis', false, { revision: first.revision, differential: false, skip: new Set([0]) });
  expect(second).toMatchObject({ articles: [kept], nextCursor: null });
  expect(second).not.toHaveProperty('shard');
});

it('does not let an old search filter exclude a newly added matching alias', async () => {
  const { editorialSearchFilter } = await import('@/lib/editorial-search');
  const nextTree = 'e'.repeat(40);
  query.mockResolvedValueOnce({ ...indexed, object: { oid: nextTree }, manifest: { ...indexed.manifest, text: JSON.stringify({
    version: indexVersion, tree, count: 1, shards: [shard], search: [editorialSearchFilter(['unrelated'])],
  }) } }).mockResolvedValueOnce({ current: { oid: nextTree, entries: [treeEntry('sample.md', '1'.repeat(40))] },
    prior: { oid: tree, entries: [treeEntry('sample.md', '2'.repeat(40))] },
  }).mockResolvedValueOnce({ a0: blob('Updated', 'user_viewer', ['Mastitis']) });
  expect(await loadEditorialBatch({ userId: 'user_viewer', roles: ['author'] }, null, 'mastitis'))
    .toMatchObject({ articles: [{ path: article.path, data: { synonyms: ['Mastitis'] } }], nextCursor: null });
});

it('reads newly assigned drafts and skips inaccessible unchanged shards during a stale status search', async () => {
  const nextTree = 'e'.repeat(40);
  const assignedShard = 'd'.repeat(40);
  const assigned = { path: 'editorial/retained.md', data: { active_author: 'user_viewer', review_status: 'drafting' } };
  const prior = [
    ...Array.from({ length: 20 }, (_, i) => treeEntry(`other-${i}.md`, '1'.repeat(40))),
    treeEntry('retained.md', '2'.repeat(40)),
  ];
  const current = [treeEntry(prior[0].name, '3'.repeat(40)), ...prior.slice(1)];
  const stale = { ...indexed, object: { oid: nextTree }, manifest: { ...indexed.manifest, text: JSON.stringify({
    version: indexVersion, tree, count: prior.length, shards: [shard, assignedShard],
    shardAccess: [
      { assignments: { user_someoneelse: 1 }, divisions: [], sections: [] },
      { assignments: { user_viewer: 1 }, divisions: [], sections: [] },
    ],
  }) } };
  const trees = { current: { oid: nextTree, entries: current }, prior: { oid: tree, entries: prior } };
  const actor = { userId: 'user_viewer', roles: ['author'] };
  query.mockResolvedValueOnce(stale).mockResolvedValueOnce(trees).mockResolvedValueOnce({
    a0: { text: '---\nactive_author: user_viewer\nreview_status: drafting\n---\n', isTruncated: false },
  });
  const first = await loadEditorialBatch(actor, null, '', false, undefined, 'drafting');
  expect(first).toMatchObject({
    articles: [{ ...assigned, path: 'editorial/other-0.md' }],
    nextCursor: { tree: nextTree, offset: 40 },
  });
  if (!first || !('articles' in first)) throw new Error('Missing search batch');
  query.mockResolvedValueOnce(stale).mockResolvedValueOnce(trees).mockResolvedValueOnce({
    shard: { oid: assignedShard, text: JSON.stringify([assigned]), isTruncated: false },
  });
  expect(await loadEditorialBatch(actor, first.nextCursor, '', false, undefined, 'drafting'))
    .toMatchObject({ articles: [assigned], nextCursor: null });
  expect(query).toHaveBeenCalledTimes(6);
  expect(query.mock.calls[5][3]).toEqual({ oid: assignedShard });
});

it('uses current draft metadata when a prior shard is missing or contains inconsistent paths', async () => {
  const nextTree = 'e'.repeat(40);
  const entries = [treeEntry('sample.md', '1'.repeat(40))];
  query.mockResolvedValueOnce({ ...indexed, object: { oid: nextTree } })
    .mockResolvedValueOnce({ current: { oid: nextTree, entries }, prior: { oid: tree, entries } })
    .mockResolvedValueOnce({ shard: { oid: shard, text: JSON.stringify([{ ...article, path: 'editorial/other.md' }]), isTruncated: false } })
    .mockResolvedValueOnce({ a0: blob('Live title') });
  expect(await loadEditorialBatch({ userId: 'user_viewer', roles: ['author'] }, null, 'live'))
    .toMatchObject({ articles: [{ path: article.path, data: { title: 'Live title' } }], nextCursor: null });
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
    .toMatchObject({ articles: [match], collections: [], hubs: [], nextCursor: null });
  expect(query).toHaveBeenCalledTimes(2);
  expect(query.mock.calls[1][3]).toEqual({ oid: selected });
});

it.each(['original title', 'original alias'])('loads the renamed draft that shadows a published match for %s', async search => {
  const { editorialSearchFilter } = await import('@/lib/editorial-search');
  const draft = { path: 'editorial/renamed.md', data: { title: 'New draft title', review_status: 'drafting' } };
  query.mockResolvedValueOnce({
    ...indexed,
    manifest: { ...indexed.manifest, text: JSON.stringify({
      version: indexVersion, tree, count: 1, shards: [shard],
      search: [editorialSearchFilter(['renamed.md', draft.data.title])],
    }) },
  }).mockResolvedValueOnce({ shard: { ...indexed.shard, text: JSON.stringify([draft]) } });

  expect(await loadEditorialBatch({ userId: 'user_viewer', roles: ['editor_in_chief'] }, null, search))
    .toMatchObject({ articles: [draft], nextCursor: null });
  expect(query.mock.calls[1][3]).toEqual({ oid: shard });
});

it.each(['pitch', 'accepted', 'drafting', 'in_review', 'approved', 'published'])(
  'skips shards without %s drafts and retains collection hubs',
  async status => {
    const { editorialSearchFilter } = await import('@/lib/editorial-search');
    const { studioArticles } = await import('@/lib/studio-articles');
    const selected = 'e'.repeat(40);
    const hub = 'd'.repeat(40);
    const match = { ...article, path: 'editorial/gram-stain.md', data: { title: 'Gram stain', active_author: 'user_viewer', review_status: status } };
    const actor = { userId: 'user_viewer', roles: ['author'] } as const;
    const viewer = async () => ({ id: actor.userId, publicMetadata: { roles: [...actor.roles] } });
    query.mockResolvedValueOnce({
      ...indexed,
      manifest: { ...indexed.manifest, text: JSON.stringify({
        version: indexVersion, tree, count: 41, shards: [shard, selected, hub],
        search: [editorialSearchFilter(['gram-stain']), editorialSearchFilter(['gram-stain']), editorialSearchFilter([], true)],
        shardStatuses: [[], [status], []],
      }) },
    }).mockResolvedValueOnce({
      shard: { oid: selected, text: JSON.stringify([match, ...Array(19).fill(article)]), isTruncated: false },
    });
    const response = await studioArticles(new Request(`https://example.org/api/studio/articles?q=gram+stain&status=${status}`), viewer);
    expect(response.status).toBe(200);
    expect(await response.json()).toMatchObject({ articles: [match], nextCursor: { tree, offset: 40 } });
    expect(query).toHaveBeenCalledTimes(2);
    expect(query.mock.calls[1][3]).toEqual({ oid: selected });
  },
);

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

it('validates a matching private revision without streaming the snapshot again', async () => {
  const { studioArticles } = await import('@/lib/studio-articles');
  const currentUser = async () => ({ id: 'user_viewer', publicMetadata: { roles: ['editor'] } });
  const url = 'https://example.com/api/studio/articles';
  query.mockResolvedValue(indexed);
  const read = jest.spyOn(globalThis, 'fetch').mockResolvedValueOnce(Response.json({
    articles: [article], collections: [], hubs: [], nextCursor: null,
  }));
  const initial = await studioArticles(new Request(url), currentUser);
  const revision = initial.headers.get('X-Studio-Revision')!;
  expect(revision).toMatch(/^[a-f0-9]{64}\.[a-f0-9]{64}$/);
  const request = new Request(url, { headers: { 'X-Studio-Revision': revision, 'X-Studio-Shards': '1' } });
  const restored = await studioArticles(request, currentUser);
  expect(restored.status).toBe(204);
  expect(restored.body).toBeNull();
  expect(restored.headers.get('Cache-Control')).toBe('private, no-store');
  expect(read).toHaveBeenCalledTimes(1);
  expect((await studioArticles(request, async () => null)).status).toBe(401);
  expect((await studioArticles(request, async () => ({ id: 'user_viewer', publicMetadata: {} }))).status).toBe(403);
  expect(query).toHaveBeenCalledTimes(2);
  expect(query.mock.calls[1][3]).toMatchObject({ includeShard: false });
});

it.each([true, false])('upgrades a partial dashboard when the snapshot is available (same revision: %s)', async sameRevision => {
  const { studioArticles } = await import('@/lib/studio-articles');
  const currentUser = async () => ({ id: 'user_viewer', publicMetadata: { roles: ['editor'] } });
  const url = 'https://example.com/api/studio/articles';
  const manifest = { version: indexVersion, tree, count: 21, shards: [shard, 'a'.repeat(40)] };
  const entries = Array.from({ length: 21 }, (_, i) => ({ ...article, path: `editorial/topic-${i}.md` }));
  query.mockResolvedValueOnce({
    ...indexed, shard: { ...indexed.shard, text: JSON.stringify(entries.slice(0, 20)) },
    manifest: {
      ...indexed.manifest, text: JSON.stringify({ ...manifest, dashboard: sameRevision ? dashboard : undefined }),
      oid: sameRevision ? indexed.manifest.oid : '9'.repeat(40),
    },
  }).mockResolvedValueOnce({
    ...indexed, manifest: { ...indexed.manifest, text: JSON.stringify({ ...manifest, dashboard }) },
  });
  const snapshot = { articles: entries, collections: [], hubs: [], nextCursor: null };
  const read = jest.spyOn(globalThis, 'fetch').mockResolvedValueOnce(Response.json(snapshot));
  const partial = await studioArticles(new Request(`${url}?paged=1`), currentUser);
  expect((await partial.json()).nextCursor).toEqual({ tree, offset: 20 });
  const revision = partial.headers.get('X-Studio-Revision')!;
  const restored = await studioArticles(new Request(url, { headers: {
    'X-Studio-Revision': revision, 'X-Studio-Shards': '1', 'X-Studio-Snapshot': '1',
  } }), currentUser);
  expect(restored.status).toBe(200);
  expect(await restored.json()).toEqual(snapshot);
  expect(read).toHaveBeenCalledTimes(1);
});

it.each(['edit', 'publication', 'rebuild'])('returns current shard hashes after %s with unchanged access', async change => {
  const actor = editorialActor('user_viewer', { roles: ['author'] });
  query.mockResolvedValueOnce(indexed);
  const first = await loadEditorialBatch(actor, null);
  if (!first || !('revision' in first)) throw new Error('Missing revision');
  const nextTree = change === 'rebuild' ? tree : 'e'.repeat(40);
  const shards = change === 'publication' ? [] : [change === 'rebuild' ? shard : 'd'.repeat(40)];
  query.mockResolvedValueOnce({
    ...indexed, object: { oid: nextTree },
    manifest: { oid: '9'.repeat(40), text: JSON.stringify({ version: indexVersion, tree: nextTree, count: shards.length, shards }), isTruncated: false },
  });
  const result = await loadEditorialBatch(actor, null, '', false, {
    revision: first.revision, differential: true, skip: new Set(),
  });
  expect(result).toMatchObject({ layout: { tree: nextTree, shards }, revision: expect.any(String) });
  expect(result).not.toMatchObject({ revision: first.revision });
  expect(query.mock.calls[1][3]).toMatchObject({ includeShard: false });
});

it('fetches the immutable shard when a warm dashboard falls back to a publication delta', async () => {
  const actor = editorialActor('user_viewer', { roles: ['editor'] });
  const removed = { ...article, path: 'editorial/published.md' };
  const manifest = { ...JSON.parse(indexed.manifest.text), count: 2 };
  const priorShard = { ...indexed.shard, text: JSON.stringify([removed, article]) };
  query.mockResolvedValueOnce({ ...indexed, shard: priorShard,
    manifest: { ...indexed.manifest, text: JSON.stringify(manifest) },
  });
  const first = await loadEditorialBatch(actor, null, '', true);
  if (!first || !('revision' in first)) throw new Error('Missing revision');
  const nextTree = 'e'.repeat(40);
  query.mockResolvedValueOnce({
    ...indexed, object: { oid: nextTree }, shard: undefined,
    manifest: {
      ...indexed.manifest, oid: '9'.repeat(40),
      text: JSON.stringify({ ...manifest, delta: { tree: nextTree, removed: [removed.path], entries: [] } }),
    },
  }).mockResolvedValueOnce({ shard: priorShard });
  expect(await loadEditorialBatch(actor, null, '', false, {
    revision: first.revision, differential: true, skip: new Set(),
  })).toMatchObject({ articles: [article], nextCursor: null });
  expect(query.mock.calls[1][3]).toMatchObject({ includeShard: false });
  expect(query.mock.calls[2][3]).toEqual({ oid: shard });
});

it.each([
  { id: 'user_other', roles: ['division_editor', 'author'], divisions: ['Medicine'] },
  { id: 'user_viewer', roles: ['author'], divisions: ['Medicine'] },
  { id: 'user_viewer', roles: ['division_editor', 'author'], divisions: ['Surgery'] },
])('rejects cache reuse after identity, roles, or scope change ($id, $roles, $divisions)', async ({ id, roles, divisions }) => {
  const actor = editorialActor('user_viewer', { roles: ['division_editor', 'author'], editorialDivisions: ['Medicine'] });
  query.mockResolvedValue(indexed);
  const first = await loadEditorialBatch(actor, null);
  if (!first || !('revision' in first)) throw new Error('Missing revision');
  const next = editorialActor(id, { roles, editorialDivisions: divisions });
  const cache = { revision: first.revision, differential: true, skip: new Set<number>() };
  expect(await loadEditorialBatch(next, null, '', false, cache)).toMatchObject({ articles: [] });
  expect(await loadEditorialBatch(next, { tree, offset: 20 }, '', false, cache)).toBeNull();
});

it('skips cached candidates including collection shards and avoids fetching them from GitHub', async () => {
  const { editorialSearchFilter } = await import('@/lib/editorial-search');
  const selected = 'e'.repeat(40);
  const entries = [{ ...article, data: { title: 'Gram stain' } }];
  query.mockResolvedValueOnce({
    ...indexed,
    manifest: { text: JSON.stringify({
      version: indexVersion, tree, count: 41, shards: [shard, dashboard, selected],
      search: [editorialSearchFilter([], true), editorialSearchFilter(['Gram stain']), editorialSearchFilter(['Gram stain'])],
    }) },
  }).mockResolvedValueOnce({ shard: { oid: selected, text: JSON.stringify(entries), isTruncated: false } });
  const result = await loadEditorialBatch({ userId: 'user_viewer', roles: ['editor'] }, null, 'gram stain', false, {
    revision: null, differential: false, skip: new Set([0, 1]),
  });
  expect(result).toMatchObject({ articles: entries, nextCursor: null });
  expect(query.mock.calls[0][3]).toMatchObject({ includeShard: false });
  expect(query.mock.calls[1][3]).toEqual({ oid: selected });
});
