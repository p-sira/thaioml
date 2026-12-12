/** @jest-environment node */
import { buildEditorialDashboards, buildEditorialIndex, type DraftTree } from '@/lib/editorial-index-build';
import { assignedDashboardPath, editorialDirectory, manifestPath, parseManifest, shardPath } from '@/lib/editorial-index';
import { gitBlobSha } from '@/lib/github-media';

it('updates changed metadata, reuses unchanged shards, and removes a shard after publication', async () => {
  const tree: DraftTree = {
    oid: 'a'.repeat(40),
    files: Array.from({ length: 41 }, (_, i) => ({
      name: `article-${i}.md`,
      oid: (i + 1).toString(16).padStart(40, '0'),
    })),
  };
  const changes = await buildEditorialIndex(tree, async files => files.map(({ name }, i) => `---\ntitle: ${name}\nsnomed_id: '${100 + i}'\n---\n`));
  const index = new Map(changes.map(({ path, content }) => [path, content!]));
  const manifest = parseManifest(index.get(manifestPath)!)!;
  expect(manifest.shards).toEqual([0, 1, 2].map(page => gitBlobSha(Buffer.from(index.get(shardPath(page))!))));
  expect(manifest.concepts?.[0]).toContain('100');
  const previous = {
    tree, manifest: { ...manifest, dashboard: 'c'.repeat(40), assignedDashboards: { user_reviewer: { 4: 'd'.repeat(40) } } },
    readShards: jest.fn(async (pages: number[]) => new Map(pages.map((page) => [page, index.get(shardPath(page))!]))),
  };
  const replacement = { ...tree.files[0], oid: 'f'.repeat(40) };
  const updatedTree = { oid: 'b'.repeat(40), files: [replacement, ...tree.files.slice(1, -1)] };
  const readDrafts = jest.fn(async () => ["---\ntitle: Reassigned\nsnomed_id: '999'\nassigned_reviewers: [user_reviewer]\n---\n"]);
  const updated = await buildEditorialIndex(updatedTree, readDrafts, previous);
  expect(readDrafts).toHaveBeenCalledWith([replacement]);
  expect(previous.readShards).toHaveBeenCalledWith([0]);
  expect(updated.map(change => change.path)).toEqual([shardPath(0), shardPath(2), manifestPath]);
  expect(updated[0].content).toContain('"assigned_reviewers":["user_reviewer"]');
  expect(updated[1].content).toBeNull();
  expect(parseManifest(updated[2].content!)?.shards[1]).toBe(manifest.shards[1]);
  expect(parseManifest(updated[2].content!)?.dashboard).toBeUndefined();
  expect(parseManifest(updated[2].content!)?.assignedDashboards).toBeUndefined();
  const concepts = parseManifest(updated[2].content!)?.concepts;
  expect(concepts?.[0]).toContain('999');
  expect(concepts?.[0]).not.toContain('100');
  expect(concepts?.[1]).toEqual(manifest.concepts?.[1]);
  expect(concepts).toHaveLength(2);

  // Upgrade an existing index using its verified summaries without rereading drafts.
  const legacy = { ...manifest, concepts: undefined };
  const readUnchangedDrafts = jest.fn(async () => []);
  const upgraded = await buildEditorialIndex(tree, readUnchangedDrafts, { ...previous, manifest: legacy });
  expect(readUnchangedDrafts).toHaveBeenCalledWith([]);
  expect(parseManifest(upgraded.at(-1)!.content!)?.concepts).toEqual(manifest.concepts);
});

it('precomputes unique assigned articles for each matching role combination', () => {
  const authorDraft = { path: `${editorialDirectory}/author.md`, data: { active_author: 'user_alice' } };
  const studentDraft = { path: `${editorialDirectory}/student.md`, data: { assigned_student_reviewers: ['user_alice'] } };
  const both = { path: `${editorialDirectory}/both.md`, data: { active_author: 'user_alice', assigned_reviewers: ['user_alice', 'user_bob'] } };
  const { files, assignedDashboards } = buildEditorialDashboards([authorDraft, studentDraft, both]);
  expect(JSON.parse(files.get(assignedDashboardPath('user_alice', 5))!).articles).toEqual([authorDraft, both]);
  expect(JSON.parse(files.get(assignedDashboardPath('user_alice', 7))!).articles).toEqual([authorDraft, studentDraft, both]);
  expect(JSON.parse(files.get(assignedDashboardPath('user_bob', 7))!).articles).toEqual([both]);
  expect(assignedDashboards.user_bob[1]).toBeUndefined();
});
