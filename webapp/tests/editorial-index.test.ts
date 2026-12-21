/** @jest-environment node */
import { buildEditorialDashboards, buildEditorialIndex, type DraftTree } from '@/lib/editorial-index-build';
import { assignedDashboardPath, editorialDirectory, indexVersion, manifestPath, parseManifest, parseShard, shardPath } from '@/lib/editorial-index';
import { editorialSearchCandidates, editorialSearchFilter, normalizeEditorialSearch } from '@/lib/editorial-search';
import { validateArticleSynonyms } from '@/lib/article-synonyms';
import { gitBlobSha } from '@/lib/github-media';

it('updates changed metadata, reuses unchanged shards, and removes a shard after publication', async () => {
  const tree: DraftTree = {
    oid: 'a'.repeat(40),
    files: Array.from({ length: 41 }, (_, i) => ({
      name: `article-${i}.md`,
      oid: (i + 1).toString(16).padStart(40, '0'),
    })),
  };
  const changes = await buildEditorialIndex(tree, async files => files.map(({ name }, i) => {
    const access = i === 20 ? 'assigned_student_reviewers: [user_reviewer]\neditorial_section: Bacteria\nreview_status: in_review\n' : '';
    return `---\ntitle: ${name}\nsnomed_id: '${100 + i}'\n${access}---\n`;
  }));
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
  const readDrafts = jest.fn(async () => ["---\ntitle: Reassigned\nsnomed_id: '999'\nassigned_reviewers: [user_reviewer]\nreview_status: approved\n---\n"]);
  const updated = await buildEditorialIndex(updatedTree, readDrafts, previous);
  expect(readDrafts).toHaveBeenCalledWith([replacement]);
  expect(previous.readShards).toHaveBeenCalledWith([0]);
  expect(updated.map(change => change.path)).toEqual([shardPath(0), shardPath(2), manifestPath]);
  expect(updated[0].content).toContain('"assigned_reviewers":["user_reviewer"]');
  expect(updated[1].content).toBeNull();
  expect(parseManifest(updated[2].content!)?.shards[1]).toBe(manifest.shards[1]);
  expect(parseManifest(updated[2].content!)?.dashboard).toBeUndefined();
  expect(parseManifest(updated[2].content!)?.assignedDashboards).toBeUndefined();
  expect(parseManifest(updated[2].content!)?.shardAccess).toEqual([
    { assignments: { user_reviewer: 4 }, divisions: [], sections: [] },
    { assignments: { user_reviewer: 2 }, divisions: [], sections: ['bacteria'] },
  ]);
  expect(parseManifest(updated[2].content!)?.shardStatuses).toEqual([['approved'], ['in_review']]);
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

it('finds draft revisions that shadow published cards even when their titles differ', () => {
  const filters = [
    editorialSearchFilter(['unrelated.md']),
    editorialSearchFilter(['existing-article.md', 'New draft title']),
    editorialSearchFilter(['Original title', 'another-article.md']),
  ];
  const statuses = { status: 'published', shardStatuses: [['drafting'], ['in_review'], ['published']], filenames: ['existing article.md'] };
  expect(editorialSearchCandidates(filters, filters.length, 'original title', 0, undefined, statuses)).toEqual([1, 2]);
});

it('precomputes unique assigned articles for each matching role combination', () => {
  const authorDraft = { path: `${editorialDirectory}/author.md`, data: { active_author: 'user_alice' } };
  const studentDraft = { path: `${editorialDirectory}/student.md`, data: { assigned_student_reviewers: ['user_alice'] } };
  const both = { path: `${editorialDirectory}/both.md`, data: { active_author: 'user_alice', assigned_reviewers: ['user_alice', 'user_bob'] } };
  const shards = ['a'.repeat(40)];
  const { files, assignedDashboards } = buildEditorialDashboards([authorDraft, studentDraft, both], shards);
  expect(JSON.parse(files.get(assignedDashboardPath('user_alice', 5))!).articles).toEqual([authorDraft, both]);
  expect(JSON.parse(files.get(assignedDashboardPath('user_alice', 7))!).articles).toEqual([authorDraft, studentDraft, both]);
  expect(JSON.parse(files.get(assignedDashboardPath('user_alice', 5))!).index).toEqual({ shards, pages: [0, 0] });
  expect(JSON.parse(files.get(assignedDashboardPath('user_bob', 7))!).articles).toEqual([both]);
  expect(assignedDashboards.user_bob[1]).toBeUndefined();
});

it('keeps dashboard snapshots when a draft save leaves its indexed summaries unchanged', async () => {
  const tree: DraftTree = { oid: 'a'.repeat(40), files: [{ name: 'topic.md', oid: 'b'.repeat(40) }] };
  const frontmatter = '---\ntitle: Topic\nactive_author: user_alice\neditorial_section: Bacteria\n---\n';
  const changes = await buildEditorialIndex(tree, async () => [frontmatter + 'Original body']);
  const manifest = parseManifest(changes[1].content)!;
  const entries = parseShard(changes[0].content!, 1)!;
  const { dashboard, assignedDashboards, scopedDashboards } = buildEditorialDashboards(entries, manifest.shards);
  const previous = {
    tree, manifest: { ...manifest, dashboard, assignedDashboards, scopedDashboards, dashboardFormat: 1 as const },
    readShards: async () => new Map<number, string>(),
  };
  const nextTree = { oid: 'c'.repeat(40), files: [{ ...tree.files[0], oid: 'd'.repeat(40) }] };
  const updated = await buildEditorialIndex(nextTree, async () => [frontmatter + 'Revised body'], previous);
  expect(updated[0]).toEqual(changes[0]);
  expect(parseManifest(updated[1].content)).toEqual({ ...previous.manifest, tree: nextTree.oid });
});

it('defers a large rebuild before requesting any draft bodies', async () => {
  const tree: DraftTree = {
    oid: 'a'.repeat(40),
    files: Array.from({ length: 4247 }, (_, i) => ({ name: `topic-${i}.md`, oid: 'b'.repeat(40) })),
  };
  const readDrafts = jest.fn(async () => []);
  expect(await buildEditorialIndex(tree, readDrafts, undefined, { pages: 4, drafts: 10 })).toEqual([]);
  expect(readDrafts).not.toHaveBeenCalled();

  const smallTree = { ...tree, files: tree.files.slice(0, 11) };
  expect(await buildEditorialIndex(smallTree, readDrafts, undefined, { pages: 4, drafts: 10 })).toEqual([]);
  expect(readDrafts).not.toHaveBeenCalled();
});

it('rebuilds older shards and indexes normalized aliases without coercing invalid metadata', async () => {
  const tree: DraftTree = { oid: 'a'.repeat(40), files: [{ name: 'topic.md', oid: 'b'.repeat(40) }] };
  const previous = {
    tree,
    manifest: { version: indexVersion - 1, tree: tree.oid, count: 1, shards: ['c'.repeat(40)], concepts: [[]], search: [] },
    readShards: jest.fn(async () => new Map<number, string>()),
  };
  const readDrafts = jest.fn(async () => ['---\ntitle: Topic\nsynonyms: [" Uncommon-alias ", 123, "", "Uncommon-alias"]\n---\n']);
  expect(parseManifest(JSON.stringify(previous.manifest))).toBeNull();
  const changes = await buildEditorialIndex(tree, readDrafts, previous);
  expect(readDrafts).toHaveBeenCalledWith(tree.files);
  expect(previous.readShards).not.toHaveBeenCalled();
  const manifest = parseManifest(changes.find(change => change.path === manifestPath)!.content!)!;
  expect(editorialSearchCandidates(manifest.search, manifest.shards.length, normalizeEditorialSearch('Uncommon alias'), 0)).toEqual([0]);
  const entries = parseShard(changes.find(change => change.path === shardPath(0))!.content!, 1)!;
  expect(entries[0].data.synonyms).toEqual(['Uncommon-alias']);
  expect(parseShard(JSON.stringify([{ ...entries[0], data: { ...entries[0].data, synonyms: [123] } }]), 1)).toBeNull();
});

it('requires nonblank string entries when writing synonym metadata', () => {
  expect(validateArticleSynonyms(undefined)).toBe(true);
  expect(validateArticleSynonyms([])).toBe(true);
  expect(validateArticleSynonyms(['Mixed Case', 'XYZ'])).toBe(true);
  expect(validateArticleSynonyms('XYZ')).toBe(false);
  expect(validateArticleSynonyms(['XYZ', 123])).toBe(false);
  expect(validateArticleSynonyms([' '])).toBe(false);
  expect(validateArticleSynonyms(null)).toBe(false);
});
