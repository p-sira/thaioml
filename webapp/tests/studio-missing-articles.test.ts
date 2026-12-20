/** @jest-environment node */
import { auth } from '@clerk/nextjs/server';
import { GET } from '@/app/api/studio/missing-articles/route';
import { indexVersion } from '@/lib/editorial-index';
import { githubQuery } from '@/lib/github-query';

jest.mock('@clerk/nextjs/server', () => ({ auth: jest.fn() }));
jest.mock('@/lib/github-query', () => ({ ...jest.requireActual('@/lib/github-query'), githubQuery: jest.fn() }));
jest.mock('@/lib/github-config', () => ({
  editorialBranch: 'editorial', getEditorialRepository: () => ({ owner: 'test', repo: 'private' }), githubToken: () => 'test',
}));
jest.mock('../.source/terminology.json', () => ({
  '100': { id: '100', label: 'Existing draft', references: [] },
  '200': { id: '200', label: 'New publication', references: [] },
  '300': { id: '300', label: 'Open topic', references: [{ url: '/articles/sample', title: 'Sample article' }] },
  '400': { id: '400', label: 'Existing publication', article: '/articles/published', references: [] },
}));
jest.mock('../.source/published-concepts.json', () => ({}));

const query = jest.mocked(githubQuery);
const tree = 'a'.repeat(40);
const shard = 'b'.repeat(40);
const blob = (data: unknown) => ({ text: JSON.stringify(data), isTruncated: false });
const file = (name: string, oid: string) => ({ name, oid, type: 'blob', mode: 0o100644 });
const manifest = (concepts: string[]) => blob({
  version: indexVersion, tree, count: concepts.length, shards: [shard], concepts: [concepts],
});
const session = (userId: string | null) => jest.mocked(auth).mockResolvedValue({ userId } as Awaited<ReturnType<typeof auth>>);

beforeEach(() => query.mockReset());

it('requires sign-in before reading the private editorial repository', async () => {
  session(null);
  expect((await GET()).status).toBe(401);
  expect(query).not.toHaveBeenCalled();
});

it('returns only public stub details and excludes both private drafts and new publications', async () => {
  session('user_reader');
  query.mockResolvedValueOnce({
    visibility: 'PRIVATE', ref: { name: 'editorial' }, object: { oid: tree }, manifest: manifest(['100']),
    published: { entries: [file('different-label.md', 'c'.repeat(40))] },
  }).mockResolvedValueOnce({ a0: { text: '---\nsnomed_id: "200"\n---\n', isTruncated: false } });
  const response = await GET();
  expect(response.status).toBe(200);
  expect(response.headers.get('Cache-Control')).toBe('private, no-store');
  expect(await response.json()).toEqual([{ id: '300', label: 'Open topic', referenceCount: 1 }]);
});

it('checks changed drafts while the index catches up and restores topics whose drafts were removed', async () => {
  session('user_reader');
  const currentTree = 'c'.repeat(40);
  const retained = file('existing.md', 'd'.repeat(40));
  const removed = file('removed.md', 'e'.repeat(40));
  const added = file('new.md', 'f'.repeat(40));
  query.mockResolvedValueOnce({
    visibility: 'PRIVATE', ref: { name: 'editorial' }, object: { oid: currentTree },
    manifest: manifest(['100', '300']), published: null,
  }).mockResolvedValueOnce({
    current: { oid: currentTree, entries: [retained, added] }, prior: { oid: tree, entries: [retained, removed] },
  }).mockResolvedValueOnce({
    shard: { ...blob([
      { path: 'editorial/existing.md', data: { snomed_id: '100' } },
      { path: 'editorial/removed.md', data: { snomed_id: '300' } },
    ]), oid: shard },
  }).mockResolvedValueOnce({ a0: { text: '---\nid: "200"\n---\n', isTruncated: false } });
  const response = await GET();
  expect(response.status).toBe(200);
  expect(await response.json()).toEqual([{ id: '300', label: 'Open topic', referenceCount: 1 }]);
});
