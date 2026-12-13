/** @jest-environment node */
import { indexVersion } from '@/lib/editorial-index';
import { findEditorialConcept } from '@/lib/editorial-concept';
import { githubQuery } from '@/lib/github-query';

jest.mock('@/lib/github-query', () => ({ ...jest.requireActual('@/lib/github-query'), githubQuery: jest.fn() }));
jest.mock('@/lib/github-config', () => ({
  editorialBranch: 'editorial', getEditorialRepository: () => ({ owner: 'test', repo: 'private' }), githubToken: () => 'test',
}));

const query = jest.mocked(githubQuery);
const tree = 'a'.repeat(40);
const shard = 'b'.repeat(40);
const path = 'editorial/unrelated-slug.md';
const blob = (data: unknown) => ({ text: JSON.stringify(data), isTruncated: false });
const actor = { userId: 'user_alice', roles: ['author'] };

function setup(concepts: string[][] | undefined, activeAuthor = 'user_alice', treeOid = tree) {
  query.mockReset();
  query.mockResolvedValueOnce({ visibility: 'PRIVATE', ref: { name: 'editorial' }, object: { oid: treeOid },
    manifest: blob({ version: indexVersion, tree, count: 1, shards: [shard], concepts }) });
  query.mockResolvedValueOnce({ p0: blob([{ path, data: { snomed_id: '123', active_author: activeAuthor } }]) });
}

it('uses actual metadata rather than the filename and reads only a matching shard', async () => {
  setup([['123']]);
  await expect(findEditorialConcept('123', actor)).resolves.toBe(path);
  expect(query).toHaveBeenCalledTimes(2);
  setup([['123']]);
  await expect(findEditorialConcept('456', actor)).resolves.toBeUndefined();
  expect(query).toHaveBeenCalledTimes(1);
});

it('resolves links from a current manifest created before the concept lookup was added', async () => {
  setup(undefined);
  await expect(findEditorialConcept('123', actor)).resolves.toBe(path);
});

it('does not expose inaccessible drafts or use an out-of-date index', async () => {
  setup([['123']], 'user_bob');
  await expect(findEditorialConcept('123', actor)).resolves.toBeUndefined();
  setup([['123']], 'user_alice', 'c'.repeat(40));
  await expect(findEditorialConcept('123', actor)).rejects.toThrow('being refreshed');
  expect(query).toHaveBeenCalledTimes(1);
});
