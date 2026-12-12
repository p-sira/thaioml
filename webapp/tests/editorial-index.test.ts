/** @jest-environment node */
import { buildEditorialIndex, type DraftTree } from '@/lib/editorial-index-build';
import { manifestPath, parseManifest, shardPath } from '@/lib/editorial-index';
import { gitBlobSha } from '@/lib/github-media';

it('updates changed metadata, reuses unchanged shards, and removes a shard after publication', async () => {
  const tree: DraftTree = {
    oid: 'a'.repeat(40),
    files: Array.from({ length: 41 }, (_, i) => ({
      name: `article-${i}.md`,
      oid: (i + 1).toString(16).padStart(40, '0'),
    })),
  };
  const changes = await buildEditorialIndex(tree, async files => files.map(({ name }) => `---\ntitle: ${name}\n---\n`));
  const index = new Map(changes.map(({ path, content }) => [path, content!]));
  const manifest = parseManifest(index.get(manifestPath)!)!;
  expect(manifest.shards).toEqual([0, 1, 2].map(page => gitBlobSha(Buffer.from(index.get(shardPath(page))!))));
  const previous = {
    tree, manifest,
    readShards: jest.fn(async (pages: number[]) => new Map(pages.map((page) => [page, index.get(shardPath(page))!]))),
  };
  const replacement = { ...tree.files[0], oid: 'f'.repeat(40) };
  const updatedTree = { oid: 'b'.repeat(40), files: [replacement, ...tree.files.slice(1, -1)] };
  const readDrafts = jest.fn(async () => ['---\ntitle: Reassigned\nassigned_reviewers: [reviewer]\n---\n']);
  const updated = await buildEditorialIndex(updatedTree, readDrafts, previous);
  expect(readDrafts).toHaveBeenCalledWith([replacement]);
  expect(previous.readShards).toHaveBeenCalledWith([0]);
  expect(updated.map(change => change.path)).toEqual([shardPath(0), shardPath(2), manifestPath]);
  expect(updated[0].content).toContain('"assigned_reviewers":["reviewer"]');
  expect(updated[1].content).toBeNull();
  expect(parseManifest(updated[2].content!)?.shards[1]).toBe(manifest.shards[1]);
});
