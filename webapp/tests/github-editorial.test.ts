/** @jest-environment node */
import { auth, clerkClient, currentUser } from '@clerk/nextjs/server';
import { Octokit } from 'octokit';
import matter from 'gray-matter';
import { parseArticleDocument, stringifyArticleDocument } from '@/lib/article-document';
import { getMarkdownFile, getArticleComparison, moveMarkdownFile, saveMarkdownFile, uploadArticleMedia, removeArticleMedia, readArticleMedia, rejectArticleRevision } from '@/lib/studio-github';
import { articleRevisionFingerprint } from '@/lib/editorial-review';
import { moveMarkdownFile as publishAction, removeArticleMedia as removeMediaAction, saveMarkdownFile as saveAction, confirmArticleSave, listArticleRevisions, loadArticleRevision } from '@/app/actions/github';
import { GET } from '@/app/api/studio/articles/route';
import { POST as uploadMediaRoute } from '@/app/api/media/route';
import { GET as getMedia } from '@/app/api/media/[slug]/[id]/route';
import type { EditorialBatch } from '@/lib/editorial';
import { inspectImage } from '@/lib/image-bytes';
import { indexJson, indexVersion, manifestPath, shardPath } from '@/lib/editorial-index';
import { gitBlobSha } from '@/lib/github-media';
import { commitEditorialFiles } from '@/lib/github-editorial-index';
import { buildEditorialIndex } from '@/lib/editorial-index-build';
import { mediaPath, privateMediaFile, publicMediaFile } from '@/lib/article-media';
import { isArticleAssignedTo } from '@/lib/editorial';
import articleVersions from '../.source/article-versions.json';
import type { PublishedVersion } from '@/lib/article-publication-index';

jest.mock('@clerk/nextjs/server', () => ({ auth: jest.fn(), currentUser: jest.fn(), clerkClient: jest.fn() }));
jest.mock('octokit', () => ({ Octokit: jest.fn() }));
jest.mock('../.source/published-concepts.json', () => ({ ['f'.repeat(40)]: '195967001' }));
jest.mock('../.source/article-versions.json', () => ({}));
jest.mock('../.source/media.json', () => ['/api/media/bacteria/f3ec9e14b9c085b55edc96155f7bd26b6fdeda2462f02af4e0279d8319b365e3.png']);

const versionManifest = articleVersions as Record<string, PublishedVersion[]>;

const draftPath = 'editorial/bacteria.md';
const articlePath = 'articles/bacteria.md';
const publication = { authorContribution: { weight: 1 } } as const;
const overridePublication = { ...publication, override: true };
const headCommit = '1'.repeat(40);
const nextCommit = '2'.repeat(40);
const imageBytes = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+aX1sAAAAASUVORK5CYII=', 'base64');
const imageId = inspectImage(imageBytes).id;
const imageFile = privateMediaFile('bacteria', imageId);
const publicImage = publicMediaFile('bacteria', imageId);
const imageRecord = { data: { type: 'file', encoding: 'base64', size: imageBytes.length, content: imageBytes.toString('base64'), sha: gitBlobSha(imageBytes) } };
const obsoleteId = 'b'.repeat(64) + '.png';
const imageBody = `![Gram stain](${mediaPath('bacteria', imageId)} "Original image; Creator: Author; Source: Original work; License: CC BY 4.0")\n`;
const draft = matter.stringify('# Bacteria\n\nTeaching content.\n', {
  title: 'Bacteria', active_author: 'user_sira', authors: ['user_sira'], assigned_student_reviewers: ['user_kk'],
  assigned_reviewers: ['user_prof'], review_status: 'in_review', ai_assistance: 'none',
});
const getContent = jest.fn();
const listCommits = jest.fn();
const compareCommits = jest.fn();
const getRepo = jest.fn();
const getTree = jest.fn();
const getRef = jest.fn();
const fetchGitHub = jest.fn();
const fetchDraftSnapshot = jest.fn();
const createRef = jest.fn();
const getCommit = jest.fn();
const createBlob = jest.fn();
const createTree = jest.fn();
const createCommit = jest.fn();
const updateRef = jest.fn();
const getBlob = jest.fn();
const list = jest.fn();
const create = jest.fn();
const requestReviewers = jest.fn();
const getUserList = jest.fn();
const getUser = jest.fn();
const mockClient = { rest: { repos: { get: getRepo, getContent, listCommits, compareCommitsWithBasehead: compareCommits },
  git: { getRef, getTree, createRef, getCommit, createBlob, createTree, createCommit, updateRef, getBlob }, pulls: { list, create, requestReviewers } } };
const stored = (content: string, sha = 'saved-sha') => ({
  data: { type: 'file', content: Buffer.from(content).toString('base64'), sha },
});
const imageRequest = (revision?: string, id = imageId, slug = 'bacteria') => {
  const url = new URL(`https://example.com${mediaPath(slug, id)}`);
  if (revision !== undefined) url.searchParams.set('revision', revision);
  return getMedia(new Request(url), { params: Promise.resolve({ slug, id }) });
};
const proposedStatus = (content: string, review_status: string) => {
  const parsed = matter(content, {});
  return matter.stringify(parsed.content, { ...parsed.data, review_status });
};
const treeOid = 'a'.repeat(40);
const stagedRoot = { sha: 'next-tree', truncated: false, tree: [{ path: 'editorial', type: 'tree', sha: 'editorial' }] };
const treeEntry = (name: string, oid: string) => ({ name, oid, type: 'blob', mode: 0o100644 });
const githubResult = (repository: unknown) => Response.json({ data: { repository } });
const snapshotBlob = (text: string) => ({ mode: 0o100644, object: { oid: gitBlobSha(Buffer.from(text)), text, isTruncated: false } });
const snapshotResult = (file: ReturnType<typeof snapshotBlob> | null, manifest: string | null, head = headCommit, visibility = 'PRIVATE') =>
  githubResult({ visibility, ref: { target: {
    oid: head,
    tree: { oid: 'f'.repeat(40) },
    editorial: { oid: treeOid, type: 'tree' },
    draft: file,
    manifest: manifest === null ? null : snapshotBlob(manifest),
  } } });
const treeResult = (entries: ReturnType<typeof treeEntry>[]) => githubResult({
  visibility: 'PRIVATE', ref: { name: 'editorial' }, object: { oid: treeOid, entries },
});
async function dashboard(cursor: EditorialBatch['nextCursor'] = null) {
  const url = new URL('https://example.com/api/studio/articles');
  if (cursor) {
    url.searchParams.set('tree', cursor.tree);
    url.searchParams.set('offset', String(cursor.offset));
  }
  const response = await GET(new Request(url));
  if (response.status !== 307) return response;
  expect(response.headers.get('cache-control')).toBe('private, no-store');
  expect(response.headers.get('location')).toBe(`/api/studio/articles?tree=${treeOid}&offset=0`);
  return GET(new Request(new URL(response.headers.get('location')!, url)));
}

const request = { kind: 'professional' as const, reviewer: 'user_prof', confirmed: true as const };

function signIn(username: string, roles: string[]) {
  jest.mocked(currentUser).mockResolvedValue({
    id: `user_${username}`, username, publicMetadata: { roles }, firstName: username, lastName: '', emailAddresses: [],
  } as unknown as Awaited<ReturnType<typeof currentUser>>);
}

describe('Editorial server actions', () => {
  const originalToken = process.env.THAIOML_BOT_GITHUB_TOKEN;
  const originalRepository = process.env.THAIOML_EDITORIAL_REPOSITORY;
  const originalFetch = globalThis.fetch;
  beforeEach(() => {
    jest.resetAllMocks();
    versionManifest['bacteria.md'] = Array.from({ length: 21 }, (_, i) => ({ version: i + 1, date: '2026-12-10', oid: 'a'.repeat(40), commit: '3'.repeat(40) }));
    fetchDraftSnapshot.mockImplementation(async () => Response.json({}, { status: 503 }));
    globalThis.fetch = (input, init) => {
      const query = typeof init?.body === 'string' ? JSON.parse(init.body).query : undefined;
      return (query?.includes('draft:file(path:$path)') ? fetchDraftSnapshot : fetchGitHub)(input, init);
    };
    process.env.THAIOML_BOT_GITHUB_TOKEN = 'test-token';
    process.env.THAIOML_EDITORIAL_REPOSITORY = 'test-owner/private-drafts';
    getRepo.mockResolvedValue({ data: { private: true, visibility: 'private' } });
    listCommits.mockResolvedValue({ data: [] });
    getRef.mockResolvedValue({ data: { object: { sha: headCommit } } });
    jest.mocked(Octokit).mockImplementation(() => mockClient as unknown as Octokit);
    jest.mocked(clerkClient).mockResolvedValue({ users: { getUserList, getUser } } as unknown as Awaited<ReturnType<typeof clerkClient>>);
    getUserList.mockImplementation(async ({ userId }) => ({ data: userId.map((id: string) => ({ id, fullName: id })) }));
    getContent.mockImplementation(async ({ path }) => {
      if (path.startsWith('editorial/') && path.endsWith('.md')) return stored(draft);
      throw { status: 404 };
    });
    getCommit.mockResolvedValue({ data: { tree: { sha: 'parent-tree' } } });
    createBlob.mockImplementation(async ({ content }) => ({ data: { sha: gitBlobSha(Buffer.from(content, 'base64')) } }));
    createTree.mockResolvedValue({ data: stagedRoot });
    createCommit.mockResolvedValue({ data: { sha: nextCommit } });
    updateRef.mockResolvedValue({ data: { object: { sha: nextCommit } } });
    getTree.mockImplementation(async ({ tree_sha }) => {
      const nodes: Record<string, string> = { 'parent-tree': 'editorial', 'next-tree': 'editorial' };
      const folder = nodes[tree_sha];
      if (folder) return { data: { tree: [{ path: folder, type: 'tree', sha: folder }] } };
      const staged = createTree.mock.calls.filter(([value]) => value.repo === 'private-drafts')
        .flatMap(([value]) => value.tree).reverse().find(entry => entry.path === draftPath);
      const sha = staged?.content === undefined ? staged?.sha : gitBlobSha(Buffer.from(staged.content));
      return { data: { tree: sha ? [{ path: 'bacteria.md', sha, type: 'blob', mode: '100644' }] : [] } };
    });
  });
  afterEach(() => { globalThis.fetch = originalFetch; });
  afterAll(() => {
    if (originalToken === undefined) delete process.env.THAIOML_BOT_GITHUB_TOKEN;
    else process.env.THAIOML_BOT_GITHUB_TOKEN = originalToken;
    if (originalRepository === undefined) delete process.env.THAIOML_EDITORIAL_REPOSITORY;
    else process.env.THAIOML_EDITORIAL_REPOSITORY = originalRepository;
  });

  it('rejects anonymous and non-editorial accounts before accessing GitHub', async () => {
    jest.mocked(currentUser).mockResolvedValue(null);
    await expect(saveMarkdownFile(draftPath, draft, 'Save', 'saved-sha')).rejects.toThrow('Sign in again');
    signIn('reader', []);
    await expect(getMarkdownFile(draftPath)).rejects.toThrow('needs an editorial role');
    expect(Octokit).not.toHaveBeenCalled();
  });

  it('blocks unassigned users from reading or mutating a draft', async () => {
    signIn('outsider', ['reviewer']);
    await expect(getMarkdownFile(draftPath)).resolves.toMatchObject({ content: null, forbidden: true });
    await expect(getArticleComparison(draftPath, 'published')).rejects.toThrow('do not have access');
    await expect(getArticleComparison(draftPath, 'reviewed')).rejects.toThrow('do not have access');
    await expect(getArticleComparison(draftPath, 'latest')).rejects.toThrow('do not have access');
    expect(listCommits).not.toHaveBeenCalled();
    await expect(saveMarkdownFile(draftPath, draft, 'Save', 'saved-sha')).rejects.toThrow('not assigned');
    expect(createRef).not.toHaveBeenCalled();
    expect(updateRef).not.toHaveBeenCalled();
  });

  it('loads the published body from the private editorial branch, independently of the draft', async () => {
    signIn('sira', ['author']);
    const published = stringifyArticleDocument('Published text.\n', { title: 'Bacteria', review_status: 'published' });
    getContent.mockImplementation(async ({ path }) => path === draftPath ? stored(draft) : stored(published));
    await expect(getArticleComparison(draftPath, 'published')).resolves.toEqual({ body: parseArticleDocument(published).content, title: 'Bacteria' });
    expect(getContent).toHaveBeenCalledWith(expect.objectContaining({ path: articlePath, ref: headCommit, repo: 'private-drafts' }));
    expect(listCommits).not.toHaveBeenCalled();
  });

  it('compares the latest saved draft at the current authorized head', async () => {
    signIn('sira', ['author']);
    const latest = matter.stringify(imageBody, { ...matter(draft).data, media_inventory: { [imageId]: 'available' } });
    getRef.mockResolvedValue({ data: { object: { sha: nextCommit } } });
    getContent.mockImplementation(async ({ path, ref }) => {
      if (path === draftPath && ref === nextCommit) return stored(latest);
      throw { status: 404 };
    });
    await expect(getArticleComparison(draftPath, 'latest')).resolves.toMatchObject({ body: imageBody, title: 'Bacteria', mediaRevision: expect.stringContaining(`v1.draft.${nextCommit}.`) });
  });

  it('lists deployed published versions newest first in bounded pages without exposing blob identifiers', async () => {
    signIn('sira', ['author']);
    const date = '2026-12-10';
    await expect(listArticleRevisions(draftPath, 1)).resolves.toEqual({
      success: true, history: { revisions: Array.from({ length: 20 }, (_, i) => ({ version: 21 - i, date })), hasMore: true },
    });
    await expect(listArticleRevisions(draftPath, 2)).resolves.toEqual({
      success: true, history: { revisions: [{ version: 1, date }], hasMore: false },
    });
    await expect(listArticleRevisions(draftPath, 3)).resolves.toEqual({ success: true, history: { revisions: [], hasMore: false } });
    expect(listCommits).not.toHaveBeenCalled();
    expect(getBlob).not.toHaveBeenCalled();
  });

  it('loads only a verified historical file and preserves the comparison title and body', async () => {
    signIn('sira', ['author']);
    const historical = matter.stringify('# Former title\n\nEarlier teaching.\n', { title: 'Former title', review_status: 'published', references: [] });
    const sha = gitBlobSha(Buffer.from(historical));
    versionManifest['bacteria.md'][2].oid = sha;
    getBlob.mockResolvedValue({ data: { encoding: 'base64', content: Buffer.from(historical).toString('base64') } });
    const result = await loadArticleRevision(draftPath, 3);
    expect(result).toEqual({ success: true, comparison: { body: 'Earlier teaching.\n', title: 'Former title' } });
    expect(getBlob).toHaveBeenCalledWith({ owner: 'test-owner', repo: 'private-drafts', file_sha: sha });
    expect(getContent.mock.calls.map(([{ path, ref }]) => [path, ref])).toEqual([[draftPath, headCommit]]);
    getBlob.mockRejectedValueOnce({ status: 404 });
    await expect(loadArticleRevision(draftPath, 3)).resolves.toEqual({ success: true, comparison: null });
    expect(listCommits).not.toHaveBeenCalled();
  });

  it('rejects undeployed versions and rechecks current article authorization before reading history', async () => {
    signIn('sira', ['author']);
    await expect(loadArticleRevision(draftPath, 22)).resolves.toEqual({ success: true, comparison: null });
    expect(getContent).toHaveBeenCalledTimes(1);
    await expect(loadArticleRevision('editorial/unpublished.md', 1)).resolves.toEqual({ success: true, comparison: null });
    await expect(listArticleRevisions('editorial/unpublished.md', 1)).resolves.toEqual({ success: true, history: { revisions: [], hasMore: false } });
    signIn('outsider', ['reviewer']);
    await expect(listArticleRevisions(draftPath, 1)).resolves.toMatchObject({ success: false, error: expect.stringContaining('do not have access') });
    await expect(loadArticleRevision(draftPath, 1)).resolves.toMatchObject({ success: false, error: expect.stringContaining('do not have access') });
    expect(listCommits).not.toHaveBeenCalled();
    expect(getBlob).not.toHaveBeenCalled();
  });

  it('requires editor access to history of an unstaged published article', async () => {
    getContent.mockImplementation(async ({ path }) => {
      if (path === articlePath) return stored(proposedStatus(draft, 'published'));
      throw { status: 404 };
    });
    signIn('sira', ['author']);
    await expect(listArticleRevisions(draftPath, 1)).resolves.toMatchObject({ success: false });
    expect(listCommits).not.toHaveBeenCalled();
    signIn('sira', ['editor']);
    await expect(listArticleRevisions(draftPath, 2)).resolves.toEqual({ success: true, history: { revisions: [{ version: 1, date: '2026-12-10' }], hasMore: false } });
  });

  it('rejects malformed history parameters before accessing GitHub', async () => {
    signIn('sira', ['admin']);
    for (const page of [0, -1, 1.5, Infinity, Number.MAX_SAFE_INTEGER + 1]) {
      await expect(listArticleRevisions(draftPath, page)).resolves.toMatchObject({ success: false });
    }
    for (const version of [-1, 1.5, Infinity, Number.MAX_SAFE_INTEGER + 1]) {
      await expect(loadArticleRevision(draftPath, version)).resolves.toMatchObject({ success: false });
    }
    await expect(listArticleRevisions('../private.md', 1)).resolves.toMatchObject({ success: false });
    await expect(loadArticleRevision('../private.md', 1)).resolves.toMatchObject({ success: false });
    await expect(loadArticleRevision(draftPath, 'a'.repeat(40) as never)).resolves.toMatchObject({ success: false });
    await expect(loadArticleRevision(draftPath, { version: 1, commit: 'editorial' } as never)).resolves.toMatchObject({ success: false });
    await expect(loadArticleRevision(draftPath, null as never)).resolves.toMatchObject({ success: false });
    expect(Octokit).not.toHaveBeenCalled();
  });

  it('finds the most recently reviewed content by verifying the recorded fingerprint in Git history', async () => {
    signIn('sira', ['author']);
    const original = parseArticleDocument(draft);
    const reviewed = stringifyArticleDocument('Reviewed text.\n', original.data);
    const parsed = parseArticleDocument(reviewed);
    const record = { reviewer: 'user_prof', recorded_by: 'user_prof', kind: 'professional', reviewed_at: '2026-12-10T12:00:00Z', revision: articleRevisionFingerprint(parsed.content, parsed.data) };
    const older = { ...record, reviewed_at: '2026-12-01T12:00:00Z', revision: articleRevisionFingerprint(original.content, original.data) };
    const current = stringifyArticleDocument('New draft text.\n', { ...original.data, review_history: [record, older] });
    getContent.mockImplementation(async ({ path, ref }) => {
      if (path === draftPath && ref === headCommit) return stored(current);
      if (path === draftPath && ref === 'old-review') return stored(draft, 'old-sha');
      if (path === draftPath && ref === 'latest-review') return stored(reviewed, 'review-sha');
      throw { status: 404 };
    });
    listCommits.mockResolvedValue({ data: [{ sha: 'old-review' }, { sha: 'latest-review' }] });
    await expect(getArticleComparison(draftPath, 'reviewed')).resolves.toEqual({ body: parsed.content, title: 'Bacteria', reviewedAt: record.reviewed_at });
    expect(listCommits).toHaveBeenCalledWith(expect.objectContaining({ path: draftPath, sha: headCommit, until: '2026-12-10T12:00:00.000Z', per_page: 2 }));
  });

  it('reads a newly recorded review directly from the trusted saved commit without searching history', async () => {
    signIn('prof', ['reviewer']);
    const sourceCommit = 'a'.repeat(40);
    getRef.mockResolvedValue({ data: { object: { sha: sourceCommit } } });
    const confirmed = await saveMarkdownFile(draftPath, draft, 'Review', 'saved-sha', request);
    const parsed = parseArticleDocument(confirmed.content);
    expect(parsed.data.review_history[0]).toMatchObject({ source_commit: sourceCommit, reviewer: 'user_prof' });
    const current = stringifyArticleDocument('Revised body.\n', parsed.data);
    getRef.mockResolvedValue({ data: { object: { sha: 'b'.repeat(40) } } });
    getContent.mockImplementation(async ({ path, ref }) => {
      if (path === draftPath && ref === sourceCommit) return stored(draft);
      if (path === draftPath) return stored(current);
      throw { status: 404 };
    });
    await expect(getArticleComparison(draftPath, 'reviewed')).resolves.toEqual({
      body: 'Teaching content.\n', title: 'Bacteria', reviewedAt: parsed.data.review_history[0].reviewed_at,
    });
    expect(listCommits).not.toHaveBeenCalled();
    expect(getContent).toHaveBeenCalledWith(expect.objectContaining({ path: draftPath, ref: sourceCommit }));
  });

  it('reports missing comparison baselines without falling back to the current draft', async () => {
    signIn('sira', ['author']);
    getContent.mockImplementation(async ({ path }) => {
      if (path === draftPath) return stored(draft);
      throw { status: 404 };
    });
    await expect(getArticleComparison(draftPath, 'published')).resolves.toBeNull();
    await expect(getArticleComparison(draftPath, 'reviewed')).resolves.toBeNull();
    expect(listCommits).not.toHaveBeenCalled();
    await expect(getArticleComparison('../private.md', 'published')).rejects.toThrow('Invalid article path');
  });

  it('loads a saved figure from the original commit after deletion and checks current access and exact image membership', async () => {
    signIn('sira', ['author']);
    const original = matter.stringify(imageBody, { ...matter(draft).data, media_inventory: { [imageId]: 'available', [obsoleteId]: 'available' } });
    getContent.mockImplementation(async ({ path, ref }) => {
      if (path === draftPath && ref === headCommit) return stored(original);
      if (path === draftPath && ref === nextCommit) return stored(draft);
      if (path === imageFile && ref === headCommit) return imageRecord;
      throw { status: 404 };
    });
    const source = await getMarkdownFile(draftPath);
    expect(source.mediaRevision).toBeTruthy();
    const token = source.mediaRevision!;
    getRef.mockResolvedValue({ data: { object: { sha: nextCommit } } });
    const response = await imageRequest(token);
    expect(response.status).toBe(200);
    expect(response.headers.get('cache-control')).toBe('private, no-store');
    expect(Buffer.from(await response.arrayBuffer())).toEqual(imageBytes);
    expect(getContent).toHaveBeenCalledWith(expect.objectContaining({ path: imageFile, ref: headCommit }));
    expect(getContent).not.toHaveBeenCalledWith(expect.objectContaining({ path: imageFile, ref: nextCommit }));
    getContent.mockClear();
    expect((await imageRequest(token, obsoleteId)).status).toBe(404);
    expect(getContent).not.toHaveBeenCalledWith(expect.objectContaining({ path: privateMediaFile('bacteria', obsoleteId) }));
    expect((await imageRequest(token.replace(headCommit, 'f'.repeat(40)))).status).toBe(404);
    expect(getContent).not.toHaveBeenCalledWith(expect.objectContaining({ ref: 'f'.repeat(40) }));
    expect((await imageRequest('')).status).toBe(404);
    expect((await imageRequest()).status).toBe(302); // current public media still redirects normally
    signIn('other', ['editor']);
    expect((await imageRequest(token)).status).toBe(404); // another authorized account cannot replay the token
    signIn('sira', ['author']);
    getContent.mockImplementation(async ({ path, ref }) => {
      if (path === draftPath && ref === nextCommit) return stored(draft.replaceAll('user_sira', 'user_other'));
      if (path === draftPath && ref === headCommit) return stored(original);
      if (path === imageFile && ref === headCommit) return imageRecord;
      throw { status: 404 };
    });
    expect((await imageRequest(token)).status).toBe(404);
  });

  it('pins a numbered publication and the last published comparison independently of a later draft', async () => {
    signIn('sira', ['author']);
    const publication = matter.stringify(imageBody, { ...matter(draft).data, review_status: 'published', media_inventory: { [imageId]: 'retained' } });
    const oldCommit = '3'.repeat(40);
    versionManifest['bacteria.md'][0].oid = gitBlobSha(Buffer.from(publication));
    getBlob.mockResolvedValue({ data: { encoding: 'base64', content: Buffer.from(publication).toString('base64') } });
    getContent.mockImplementation(async ({ path, ref }) => {
      if (path === draftPath) return stored(draft);
      if (path === articlePath && [headCommit, oldCommit].includes(ref)) return stored(publication);
      if (path === publicImage && [headCommit, oldCommit].includes(ref)) return imageRecord;
      throw { status: 404 };
    });
    const numbered = await loadArticleRevision(draftPath, 1);
    const published = await getArticleComparison(draftPath, 'published');
    expect(numbered).toMatchObject({ success: true, comparison: { mediaRevision: expect.any(String) } });
    expect(published?.mediaRevision).toBeTruthy();
    getRef.mockResolvedValue({ data: { object: { sha: nextCommit } } });
    if (!numbered.success || !numbered.comparison?.mediaRevision) throw new Error('Missing numbered publication token');
    expect((await imageRequest(numbered.comparison.mediaRevision)).status).toBe(200);
    expect((await imageRequest(published!.mediaRevision!)).status).toBe(200);
    expect(getContent).toHaveBeenCalledWith(expect.objectContaining({ path: publicImage, ref: oldCommit }));
    expect(getContent).toHaveBeenCalledWith(expect.objectContaining({ path: publicImage, ref: headCommit }));
    expect(getContent).not.toHaveBeenCalledWith(expect.objectContaining({ path: publicImage, ref: nextCommit }));
    delete versionManifest['bacteria.md'][0].commit;
    const legacyManifest = await loadArticleRevision(draftPath, 1);
    expect(legacyManifest).toMatchObject({ success: true, comparison: { body: expect.stringContaining(mediaPath('bacteria', imageId)) } });
    if (legacyManifest.success) expect(legacyManifest.comparison?.mediaRevision).toBeUndefined();
  });

  it('pins reviewed figures and confirmed saved changes to their actual commits', async () => {
    signIn('sira', ['author']);
    const original = matter.stringify(imageBody, { ...matter(draft).data, review_status: 'drafting', media_inventory: { [imageId]: 'retained' } });
    const parsed = parseArticleDocument(original);
    const legacyRecord = { reviewer: 'user_prof', recorded_by: 'user_prof', kind: 'professional', reviewed_at: '2026-12-10T12:00:00Z', revision: articleRevisionFingerprint(parsed.content, parsed.data) };
    const record = { ...legacyRecord, source_commit: headCommit };
    const current = stringifyArticleDocument('New text.\n', { ...parsed.data, review_history: [record] });
    getRef.mockResolvedValue({ data: { object: { sha: nextCommit } } });
    getContent.mockImplementation(async ({ path, ref }) => {
      if (path === draftPath && ref === headCommit) return stored(original);
      if (path === draftPath && ref === nextCommit) return stored(current);
      if (path === publicImage && ref === headCommit) return imageRecord;
      throw { status: 404 };
    });
    const reviewed = await getArticleComparison(draftPath, 'reviewed');
    expect(reviewed?.mediaRevision).toBeTruthy();
    expect((await imageRequest(reviewed!.mediaRevision!)).status).toBe(200);
    expect(getContent).toHaveBeenCalledWith(expect.objectContaining({ path: publicImage, ref: headCommit }));
    const legacy = stringifyArticleDocument('New text.\n', { ...parsed.data, review_history: [legacyRecord] });
    getContent.mockImplementation(async ({ path, ref }) => {
      if (path === draftPath && ref === headCommit) return stored(original, gitBlobSha(Buffer.from(original)));
      if (path === draftPath && ref === nextCommit) return stored(legacy);
      if (path === publicImage && ref === headCommit) return imageRecord;
      throw { status: 404 };
    });
    listCommits.mockResolvedValue({ data: [{ sha: headCommit }] });
    const legacyReviewed = await getArticleComparison(draftPath, 'reviewed');
    expect(legacyReviewed?.mediaRevision).toBe(reviewed?.mediaRevision);
    getRef.mockResolvedValue({ data: { object: { sha: headCommit } } });
    const saved = await saveMarkdownFile(draftPath, original.replace('Gram stain', 'Updated figure'), 'Save', gitBlobSha(Buffer.from(original)));
    expect(saved.mediaRevision).toBeTruthy();
    getRef.mockResolvedValue({ data: { object: { sha: nextCommit } } });
    getContent.mockImplementation(async ({ path, ref }) => {
      if (path === draftPath && ref === nextCommit) return stored(saved.content, saved.sha);
      if (path === publicImage && ref === nextCommit) return imageRecord;
      throw { status: 404 };
    });
    expect((await imageRequest(saved.mediaRevision!)).status).toBe(200);
    expect(getContent).toHaveBeenCalledWith(expect.objectContaining({ path: publicImage, ref: nextCommit }));
  });

  it('fails closed when private storage is missing, public, or inaccessible', async () => {
    signIn('sira', ['admin']);
    delete process.env.THAIOML_EDITORIAL_REPOSITORY;
    await expect(saveMarkdownFile(draftPath, draft, 'Save', 'saved-sha')).rejects.toThrow('separate private');
    process.env.THAIOML_EDITORIAL_REPOSITORY = 'P-SIRA/THAIOML';
    await expect(saveMarkdownFile(draftPath, draft, 'Save', 'saved-sha')).rejects.toThrow('separate private');
    expect(getRepo).not.toHaveBeenCalled();
    process.env.THAIOML_EDITORIAL_REPOSITORY = 'test-owner/private-drafts';
    getRepo.mockResolvedValueOnce({ data: { private: false, visibility: 'public' } });
    await expect(saveMarkdownFile(draftPath, draft, 'Save', 'saved-sha')).rejects.toThrow('must be private');
    getRef.mockRejectedValueOnce({ status: 404 });
    await expect(getMarkdownFile(draftPath)).rejects.toMatchObject({ status: 404 });
    expect(getContent).not.toHaveBeenCalled();
    expect(updateRef).not.toHaveBeenCalled();
    expect(createRef).not.toHaveBeenCalled();
  });

  it('lists more than 1,000 drafts in live batches of 10 from a pinned tree', async () => {
    signIn('sira', ['admin']);
    const count = 1304;
    const sha = (i: number) => i.toString(16).padStart(40, '0');
    const entries = Array.from({ length: count }, (_, i) => treeEntry(`article-${i}.md`, sha(i + 1)));
    let blobRequests = 0;
    fetchGitHub.mockImplementation(async (_url, options: RequestInit) => {
      const { query, variables } = JSON.parse(String(options.body));
      expect(variables.repo).toBe('private-drafts');
      if (query.includes('qualifiedName')) return treeResult(entries);
      blobRequests++;
      const blobs = Array.from(query.matchAll(/a(\d+):object\(oid:"([a-f0-9]+)"\)/g), ([, alias, oid]) => [`a${alias}`, {
        text: stringifyArticleDocument('# Draft\n', { title: `Article ${parseInt(oid, 16)}`, active_author: 'user_sira', review_status: 'drafting', references: [] }),
        isTruncated: false,
      }]);
      expect(blobs).toHaveLength(Math.min(10, count - (blobRequests - 1) * 10));
      return githubResult(Object.fromEntries(blobs));
    });
    const response = await dashboard();
    expect(response.headers.get('cache-control')).toBe('private, no-store');
    const first: EditorialBatch = await response.json();
    expect(first.articles).toHaveLength(10);
    const articles = [...first.articles];
    let cursor = first.nextCursor;
    while (cursor) {
      const batch: EditorialBatch = await (await dashboard(cursor)).json();
      articles.push(...batch.articles);
      cursor = batch.nextCursor;
    }
    expect(articles).toHaveLength(count);
    expect(new Set(articles.map(article => article.path)).size).toBe(count);
    expect(blobRequests).toBe(Math.ceil(count / 10));
    expect(fetchGitHub).toHaveBeenCalledTimes(blobRequests * 2 + Math.ceil(count / 20));
    expect(articles[0].data).not.toHaveProperty('references');
    expect(articles.every(article => isArticleAssignedTo(article, 'user_sira', {
      isEditor: true, isAuthor: false, isReviewer: false, isStudentReviewer: false,
    }))).toBe(true);
  });

  it('rejects a tree change between an index miss and the redirected live read', async () => {
    signIn('sira', ['admin']);
    fetchGitHub.mockResolvedValueOnce(treeResult([])).mockResolvedValueOnce(githubResult({
      visibility: 'PRIVATE', ref: { name: 'editorial' }, object: { oid: 'b'.repeat(40), entries: [] },
    }));
    expect((await dashboard()).status).toBe(409);
    expect(fetchGitHub).toHaveBeenCalledTimes(2);
  });

  it('returns a full indexed shard and a pinned cursor without a live read', async () => {
    signIn('sira', ['editor']);
    const articles = Array.from({ length: 20 }, (_, index) => ({
      path: `editorial/topic-${index}.md`, data: { title: `Topic ${index}` },
    }));
    const text = indexJson(articles);
    const oid = gitBlobSha(Buffer.from(text));
    fetchGitHub.mockResolvedValueOnce(githubResult({
      visibility: 'PRIVATE', ref: { name: 'editorial' }, object: { oid: treeOid },
      manifest: { text: indexJson({ version: indexVersion, tree: treeOid, count: 21, shards: [oid, 'b'.repeat(40)] }), isTruncated: false },
      shard: { oid, text, isTruncated: false },
    }));
    expect(await (await dashboard()).json()).toMatchObject({ articles, nextCursor: { tree: treeOid, offset: 20 } });
    expect(fetchGitHub).toHaveBeenCalledTimes(1);
  });

  it('filters unassigned drafts and rejects stale cursors before requesting blobs', async () => {
    signIn('kk', ['student_reviewer']);
    const entries = [treeEntry('409822003.md', 'a'.repeat(40)), treeEntry('helminths.md', 'b'.repeat(40))];
    const body = '## Gram-positive bacteria\r\n- [Staphylococcus](snomed:65195000)\r\n';
    fetchGitHub.mockResolvedValueOnce(treeResult(entries)).mockResolvedValueOnce(treeResult(entries)).mockResolvedValueOnce(githubResult({
      a0: { text: draft.slice(0, draft.indexOf('# Bacteria')).replaceAll('\n', '\r\n') + body, isTruncated: false },
      a1: { text: matter.stringify('# Private', { title: 'Unassigned', active_author: 'user_other' }), isTruncated: false },
    })).mockResolvedValueOnce(treeResult(entries));
    const path = 'editorial/409822003.md';
    const batch: EditorialBatch = await (await dashboard()).json();
    expect(batch.articles.map(article => article.path)).toEqual([path]);
    expect(batch.hubs).toEqual([{ path, body }]);
    expect((await dashboard({ tree: 'b'.repeat(40), offset: 20 })).status).toBe(409);
    expect(fetchGitHub).toHaveBeenCalledTimes(4);
  });

  it('uses one GitHub query for a verified shard and checks the viewer against the indexed assignments', async () => {
    const articles = [
      { path: draftPath, data: { title: 'Bacteria', assigned_reviewers: ['user_prof'] } },
      { path: 'editorial/other.md', data: { title: 'Private', assigned_reviewers: ['user_other'] } },
    ];
    const text = indexJson(articles);
    const oid = gitBlobSha(Buffer.from(text));
    fetchGitHub.mockResolvedValueOnce(githubResult({
      visibility: 'PRIVATE', ref: { name: 'editorial' }, object: { oid: treeOid },
      manifest: { text: indexJson({ version: indexVersion, tree: treeOid, count: 2, shards: [oid] }), isTruncated: false },
      shard: { oid, text, isTruncated: false },
    }));
    signIn('prof', ['reviewer']);
    expect(await (await dashboard()).json()).toMatchObject({ articles: [articles[0]], nextCursor: null, hubs: [] });
    expect(fetchGitHub).toHaveBeenCalledTimes(1);
  });

  it.each(['tree', 'shard'])('ignores index assignments when the %s hash mismatches', async mismatch => {
    const text = indexJson([{ path: draftPath, data: { title: 'Private', assigned_reviewers: ['user_prof'] } }]);
    const oid = gitBlobSha(Buffer.from(text));
    fetchGitHub.mockResolvedValueOnce(githubResult({
      visibility: 'PRIVATE', ref: { name: 'editorial' }, object: { oid: treeOid },
      manifest: { text: indexJson({ version: indexVersion, tree: mismatch === 'tree' ? 'b'.repeat(40) : treeOid, count: 1, shards: [oid] }), isTruncated: false },
      shard: { oid: mismatch === 'shard' ? 'c'.repeat(40) : oid, text, isTruncated: false },
    })).mockResolvedValueOnce(treeResult([treeEntry('bacteria.md', 'd'.repeat(40))]))
      .mockResolvedValueOnce(githubResult({ a0: { text: matter.stringify('# Private', { assigned_reviewers: ['user_other'] }), isTruncated: false } }));
    signIn('prof', ['reviewer']);
    expect(await (await dashboard()).json()).toMatchObject({ articles: [], nextCursor: null });
    expect(fetchGitHub).toHaveBeenCalledTimes(3);
  });

  it('commits comment data and anchors without rewriting the saved article', async () => {
    signIn('prof', ['reviewer']);
    const source = draft.replace('title: Bacteria', 'title: "Bacteria" # original title')
      + '\n\n```thaioml-references\n[]\n```\n';
    getContent.mockImplementation(async ({ path }) => {
      if (path === draftPath) return stored(source);
      throw { status: 404 };
    });
    const original = parseArticleDocument(source);
    const comment = {
      id: 'comment_test', createdAt: '2026-12-12T03:04:05Z',
      author: { id: 'user_prof', name: 'Reviewer', username: 'prof' },
      content: 'Comment', status: 'open', replies: [],
    };
    const body = original.content.replace('Teaching content.', '<mark data-comment-id="comment_test">Teaching</mark> content.');
    const commentsOnly = { commentsOnly: true } as const;
    await expect(saveAction(draftPath, JSON.stringify({ comments: [comment], body: body.replace('content.', 'edited.') }), '', 'saved-sha', commentsOnly))
      .resolves.toMatchObject({ success: false });
    expect(updateRef).not.toHaveBeenCalled();

    const result = await saveMarkdownFile(draftPath, JSON.stringify({ comments: [comment], body }), '', 'saved-sha', commentsOnly);
    const saved = parseArticleDocument(result.content);
    expect(saved).toEqual({ data: { ...original.data, comments: [comment] }, content: body });
    expect(result.content).toContain('title: "Bacteria" # original title');
    expect(result.content).toContain('\n\n```thaioml-references\n[]\n```\n');
    expect(createCommit).toHaveBeenCalledWith(expect.objectContaining({ message: expect.stringContaining('Update comments on editorial/bacteria.md') }));
    expect(updateRef).toHaveBeenCalledTimes(1);
  });

  it('returns a reviewed draft without a separate reason and rejects a stale handoff', async () => {
    signIn('prof', ['reviewer']);
    const transition = { action: 'request_changes' } as const;
    await expect(saveAction(draftPath, draft, 'Request changes', 'old-sha', transition))
      .resolves.toMatchObject({ success: false, code: 'article_changed' });
    expect(updateRef).not.toHaveBeenCalled();
    const result = await saveMarkdownFile(draftPath, draft, 'Request changes', 'saved-sha', transition);
    expect(matter(result.content).data).toMatchObject({ review_status: 'drafting', review_history: [] });
    expect(updateRef).toHaveBeenCalledTimes(1);
    expect(updateRef).toHaveBeenCalledWith(expect.objectContaining({ force: false }));
  });

  it('checks the saved SHA but skips indexing and writes for an unchanged canonical draft', async () => {
    signIn('sira', ['editor']);
    const saved = await saveMarkdownFile(draftPath, draft, 'Save', 'saved-sha');
    getContent.mockResolvedValue(stored(saved.content, saved.sha));
    jest.clearAllMocks();

    await expect(saveMarkdownFile(draftPath, saved.content, 'Save', 'old-sha')).rejects.toThrow('Reload');
    await expect(saveMarkdownFile(draftPath, saved.content, 'Save', saved.sha)).resolves.toEqual(saved);
    expect(getContent).toHaveBeenCalledTimes(2);
    expect(getCommit).not.toHaveBeenCalled();
    expect(createTree).not.toHaveBeenCalled();
    expect(updateRef).not.toHaveBeenCalled();
    expect(getUserList).not.toHaveBeenCalled();
  });

  it('saves a body edit from one pinned snapshot and updates only the manifest binding', async () => {
    signIn('sira', ['editor', 'author']);
    const editable = proposedStatus(draft, 'drafting');
    getContent.mockImplementation(async ({ path }) => {
      if (path === draftPath) return stored(editable);
      throw { status: 404 };
    });
    const saved = await saveMarkdownFile(draftPath, editable, 'Save', 'saved-sha');
    const nextOid = 'b'.repeat(40);
    const generated = await buildEditorialIndex({ oid: treeOid, files: [{ name: 'bacteria.md', oid: saved.sha }] },
      async () => [saved.content]);
    const manifest = { ...JSON.parse(generated.at(-1)!.content!), dashboard: 'd'.repeat(40) };
    jest.clearAllMocks();
    fetchDraftSnapshot.mockResolvedValueOnce(snapshotResult(snapshotBlob(saved.content), indexJson(manifest)));
    createTree.mockResolvedValueOnce({ data: { ...stagedRoot, tree: [{ path: 'editorial', type: 'tree', sha: nextOid }] } });

    await expect(saveAction(draftPath, saved.content.replace('Teaching content.', 'Revised teaching content.'), 'Save', saved.sha))
      .resolves.toMatchObject({ success: true });

    expect(fetchDraftSnapshot).toHaveBeenCalledTimes(1);
    for (const read of [getRepo, getRef, getContent, getCommit, getTree, fetchGitHub]) expect(read).not.toHaveBeenCalled();
    expect(createTree).toHaveBeenNthCalledWith(1, expect.objectContaining({ base_tree: 'f'.repeat(40) }));
    expect(createTree).toHaveBeenNthCalledWith(2, expect.objectContaining({
      tree: [expect.objectContaining({ path: manifestPath, content: indexJson({ ...manifest, tree: nextOid }) })],
    }));
    expect(createCommit).toHaveBeenCalledWith(expect.objectContaining({ parents: [headCommit] }));
    expect(updateRef).toHaveBeenCalledWith(expect.objectContaining({ force: false }));
  });

  it('keeps the revision guard on the batched save path and falls back for truncated text', async () => {
    signIn('sira', ['editor']);
    const file = snapshotBlob(draft);
    fetchDraftSnapshot.mockResolvedValueOnce(snapshotResult(file, null));
    await expect(saveAction(draftPath, draft, 'Save', 'old-sha')).resolves.toMatchObject({ success: false, code: 'article_changed' });
    expect(getContent).not.toHaveBeenCalled();
    expect(updateRef).not.toHaveBeenCalled();

    fetchDraftSnapshot.mockResolvedValueOnce(snapshotResult({ ...file, object: { ...file.object, isTruncated: true } }, null));
    await expect(saveMarkdownFile(draftPath, draft, 'Save', 'saved-sha')).resolves.toMatchObject({ success: true });
    expect(getRepo).toHaveBeenCalledTimes(1);
    expect(getContent).toHaveBeenCalledWith(expect.objectContaining({ path: draftPath, ref: headCommit }));
  });

  it('updates the shard when a body edit changes a collection even with identical frontmatter', async () => {
    signIn('sira', ['editor', 'author']);
    const editable = proposedStatus(draft, 'drafting');
    getContent.mockImplementation(async ({ path }) => {
      if (path === draftPath) return stored(editable);
      throw { status: 404 };
    });
    const hub = matter.stringify('# Bacteria\n\n## Gram-positive bacteria\n\n- [Streptococcus](/articles/streptococcus)\n',
      { ...matter(editable, {}).data, snomed_id: '409822003' });
    getContent.mockResolvedValueOnce(stored(hub));
    const saved = await saveMarkdownFile(draftPath, hub, 'Save', 'saved-sha');
    const generated = await buildEditorialIndex({ oid: treeOid, files: [{ name: 'bacteria.md', oid: saved.sha }] },
      async () => [saved.content]);
    jest.clearAllMocks();
    fetchDraftSnapshot.mockResolvedValueOnce(snapshotResult(snapshotBlob(saved.content), generated.at(-1)!.content));
    getTree.mockResolvedValueOnce({ data: { tree: [{ path: 'bacteria.md', sha: saved.sha, mode: '100644', type: 'blob' }] } });
    createTree.mockResolvedValueOnce({ data: { ...stagedRoot, tree: [{ path: 'editorial', type: 'tree', sha: 'b'.repeat(40) }] } });

    await saveMarkdownFile(draftPath, saved.content.replace('/articles/streptococcus', '/articles/staphylococcus'), 'Save', saved.sha);

    expect(getTree).toHaveBeenCalledWith(expect.objectContaining({ tree_sha: treeOid }));
    const [shard] = createTree.mock.calls[1][0].tree;
    expect(shard.path).toBe(shardPath(0));
    expect(JSON.parse(shard.content)).toMatchObject([{ collection: { targets: ['staphylococcus'] } }]);
  });

  it('rejects a non-private snapshot before any REST calls', async () => {
    signIn('sira', ['editor']);
    fetchDraftSnapshot.mockResolvedValueOnce(snapshotResult(snapshotBlob(draft), null, headCommit, 'PUBLIC'));
    await expect(saveMarkdownFile(draftPath, draft, 'Save', 'saved-sha')).rejects.toThrow('must be private');
    expect(getRepo).not.toHaveBeenCalled();
    expect(getContent).not.toHaveBeenCalled();
    expect(updateRef).not.toHaveBeenCalled();
  });

  it('refreshes the batched snapshot and logs retry timing after a branch conflict', async () => {
    signIn('sira', ['editor', 'author']);
    const editable = proposedStatus(draft, 'drafting');
    getContent.mockImplementation(async ({ path }) => {
      if (path === draftPath) return stored(editable);
      throw { status: 404 };
    });
    const laterHead = '7'.repeat(40);
    const storedDraft = snapshotBlob(editable);
    fetchDraftSnapshot.mockResolvedValueOnce(snapshotResult(storedDraft, null))
      .mockResolvedValueOnce(snapshotResult(snapshotBlob(editable.replace('Teaching content.', 'Someone else edited.')), null, laterHead));
    updateRef.mockRejectedValueOnce({ status: 409 });
    getRef.mockResolvedValueOnce({ data: { object: { sha: laterHead } } });
    const timingLog = jest.spyOn(console, 'info').mockImplementation(() => {});
    try {
      await expect(saveAction(draftPath, editable.replace('Teaching content.', 'My edit.'), 'Save', storedDraft.object.oid))
        .resolves.toMatchObject({ success: false, code: 'article_changed' });
      expect(currentUser).toHaveBeenCalledTimes(2);
      expect(fetchDraftSnapshot).toHaveBeenCalledTimes(2);
      expect(updateRef).toHaveBeenCalledTimes(1);
      expect(timingLog).toHaveBeenCalledWith('Studio article save timing', expect.objectContaining({
        operation: 'save', outcome: 'revision_changed', retries: 1,
        stageMs: expect.objectContaining({ 'wait to retry the branch update': expect.any(Number) }),
      }));
    } finally {
      timingLog.mockRestore();
    }
  });

  it('reuses the pinned directory listing when replacing a single indexed draft', async () => {
    signIn('sira', ['editor', 'author']);
    const editable = proposedStatus(draft, 'drafting');
    getContent.mockImplementation(async ({ path }) => {
      if (path === draftPath) return stored(editable);
      throw { status: 404 };
    });
    const nextOid = 'b'.repeat(40);
    const head = 'c'.repeat(40);
    const other = { path: 'editorial/other.md', data: { title: 'Other' } };
    const text = indexJson([{ path: draftPath, data: { title: 'Bacteria' } }, other]);
    const manifest = indexJson({
      version: indexVersion, tree: treeOid, count: 2, shards: [gitBlobSha(Buffer.from(text))],
      dashboard: 'd'.repeat(40),
    });
    getRef.mockResolvedValue({ data: { object: { sha: head } } });
    getContent.mockImplementation(async ({ path }) => path === manifestPath
      ? { data: { ...stored(manifest).data, encoding: 'base64' } } : stored(editable));
    getTree.mockResolvedValueOnce({ data: { tree: [{ path: 'editorial', type: 'tree', sha: treeOid }] } })
      .mockResolvedValueOnce({ data: { tree: [
        { path: 'bacteria.md', sha: gitBlobSha(Buffer.from(editable)), mode: '100644', type: 'blob' },
        { path: 'other.md', sha: 'e'.repeat(40), mode: '100644', type: 'blob' },
      ] } });
    createTree.mockResolvedValueOnce({ data: { ...stagedRoot, tree: [{ path: 'editorial', type: 'tree', sha: nextOid }] } });
    fetchGitHub.mockResolvedValueOnce(githubResult({ p0: { text, isTruncated: false } }));

    await saveMarkdownFile(draftPath, editable.replace('title: Bacteria', 'title: Updated'), 'Save', 'saved-sha');
    expect(getTree.mock.calls.map(([{ tree_sha }]) => tree_sha)).toEqual(['parent-tree', treeOid]);
    expect(fetchGitHub).toHaveBeenCalledTimes(1);
    const [shard, updated] = createTree.mock.calls[1][0].tree;
    expect(JSON.parse(shard.content)).toMatchObject([{ path: draftPath, data: { title: 'Updated' } }, other]);
    expect(JSON.parse(updated.content)).toMatchObject({ tree: nextOid, shards: [gitBlobSha(Buffer.from(shard.content))] });
    expect(JSON.parse(updated.content)).not.toHaveProperty('dashboard');
    expect(updateRef).toHaveBeenCalledTimes(1);
  });

  it('publishes and extends a tree-bound index delta in the same atomic commit', async () => {
    const nextOid = 'b'.repeat(40);
    const afterEdit = 'c'.repeat(40);
    const head = 'd'.repeat(40);
    const repository = { owner: 'test-owner', repo: 'private-drafts' };
    const identity = { name: 'Editor', email: 'editor@example.com' };
    const manifest = { version: indexVersion, tree: treeOid, count: 5239, shards: Array(262).fill('e'.repeat(40)) };
    const manifestContent = (value: unknown) => ({ data: { ...stored(JSON.stringify(value)).data, encoding: 'base64' } });
    getContent.mockResolvedValueOnce(manifestContent(manifest));
    getTree.mockResolvedValueOnce({ data: { tree: [{ path: 'editorial', type: 'tree', sha: treeOid }] } });
    createTree.mockResolvedValueOnce({ data: { ...stagedRoot, tree: [{ path: 'editorial', type: 'tree', sha: nextOid }] } });
    await commitEditorialFiles(mockClient as unknown as Octokit, repository, head,
      [{ path: articlePath, content: draft }, { path: draftPath, bytes: null }], 'Publish', identity);
    expect(getTree).toHaveBeenCalledTimes(1);
    expect(fetchGitHub).not.toHaveBeenCalled();
    const published = JSON.parse(createTree.mock.calls[1][0].tree[0].content);
    expect(published).toEqual({ ...manifest, delta: { tree: nextOid, removed: [draftPath], entries: [] } });
    expect(createCommit).toHaveBeenCalledTimes(1);
    expect(updateRef).toHaveBeenCalledTimes(1);

    jest.clearAllMocks();
    getContent.mockResolvedValueOnce(manifestContent(published));
    getTree.mockResolvedValueOnce({ data: { tree: [{ path: 'editorial', type: 'tree', sha: nextOid }] } });
    createTree.mockResolvedValueOnce({ data: { ...stagedRoot, tree: [{ path: 'editorial', type: 'tree', sha: afterEdit }] } });
    const changedPath = 'editorial/mastitis.md';
    await commitEditorialFiles(mockClient as unknown as Octokit, repository, head,
      [{ path: changedPath, content: matter.stringify('', { title: 'Mastitis', active_author: 'user_viewer' }) }], 'Save', identity);
    expect(getTree).toHaveBeenCalledTimes(1);
    expect(fetchGitHub).not.toHaveBeenCalled();
    expect(JSON.parse(createTree.mock.calls[1][0].tree[0].content)).toMatchObject({ ...manifest,
      delta: { tree: afterEdit, removed: [draftPath], entries: [{ path: changedPath, data: { title: 'Mastitis', active_author: 'user_viewer' } }] },
    });
    expect(updateRef).toHaveBeenCalledTimes(1);
  });

  it('publishes without listing thousands of drafts when an external edit invalidates the index', async () => {
    const manifest = { version: indexVersion, tree: treeOid, count: 5288, shards: Array(265).fill('e'.repeat(40)) };
    getContent.mockResolvedValueOnce({ data: { ...stored(JSON.stringify(manifest)).data, encoding: 'base64' } });
    getTree.mockResolvedValueOnce({ data: { tree: [{ path: 'editorial', type: 'tree', sha: 'c'.repeat(40) }] } });
    createTree.mockResolvedValueOnce({ data: { ...stagedRoot, tree: [{ path: 'editorial', type: 'tree', sha: 'b'.repeat(40) }] } });
    await commitEditorialFiles(mockClient as unknown as Octokit, { owner: 'test-owner', repo: 'private-drafts' }, headCommit,
      [{ path: articlePath, content: draft }, { path: draftPath, bytes: null }], 'Publish', { name: 'Editor', email: 'editor@example.com' });
    expect(getTree).toHaveBeenCalledTimes(1);
    expect(createTree).toHaveBeenCalledTimes(1);
    expect(updateRef).toHaveBeenCalledTimes(1);
  });

  it('keeps the editorial ref untouched if the index tree cannot be staged', async () => {
    signIn('sira', ['editor']);
    createTree.mockResolvedValueOnce({ data: stagedRoot }).mockRejectedValueOnce(new Error('Index write failed'));
    await expect(saveMarkdownFile(draftPath, draft, 'Save', 'saved-sha')).rejects.toThrow('Index write failed');
    expect(createCommit).not.toHaveBeenCalled();
    expect(updateRef).not.toHaveBeenCalled();
  });

  it('commits a draft without rebuilding a large stale index in the save request', async () => {
    signIn('sira', ['editor']);
    getTree.mockResolvedValueOnce({ data: { tree: Array.from({ length: 4247 }, (_, i) => ({
      path: `topic-${i}.md`, sha: 'a'.repeat(40), mode: '100644', type: 'blob',
    })) } });
    await expect(saveAction(draftPath, draft, 'Save', 'saved-sha')).resolves.toMatchObject({ success: true });
    expect(fetchGitHub).not.toHaveBeenCalled();
    expect(createTree).toHaveBeenCalledTimes(1);
    expect(createCommit).toHaveBeenCalledWith(expect.objectContaining({ tree: 'next-tree', parents: [headCommit] }));
    expect(updateRef).toHaveBeenCalledWith(expect.objectContaining({ sha: nextCommit, force: false }));
  });

  it('fetches the root separately when GitHub truncates the staged tree', async () => {
    signIn('sira', ['editor']);
    createTree.mockResolvedValueOnce({ data: { ...stagedRoot, tree: [], truncated: true } });
    await expect(saveMarkdownFile(draftPath, draft, 'Save', 'saved-sha')).resolves.toMatchObject({ success: true });
    expect(getTree.mock.calls.map(([{ tree_sha }]) => tree_sha)).toEqual(['next-tree', 'editorial']);
    expect(createTree).toHaveBeenLastCalledWith(expect.objectContaining({ tree: [
      expect.objectContaining({ path: shardPath(0) }),
      expect.objectContaining({ path: manifestPath }),
    ] }));
  });

  it('requires an editorial account and a valid cursor before querying GitHub', async () => {
    jest.mocked(currentUser).mockResolvedValue(null);
    expect((await dashboard()).status).toBe(401);
    signIn('reader', []);
    expect((await dashboard()).status).toBe(403);
    signIn('sira', ['admin']);
    expect((await dashboard({ tree: treeOid, offset: -1 })).status).toBe(400);
    expect(fetchGitHub).not.toHaveBeenCalled();
  });

  it('rejects a proxy review for an unqualified reviewer or against a stale SHA', async () => {
    signIn('sira', ['editor', 'author']);
    getUser.mockResolvedValue({ publicMetadata: { roles: ['student_reviewer'] } });
    await expect(saveMarkdownFile(draftPath, draft, 'Record review', 'old-sha', request)).rejects.toThrow('Reload');
    await expect(saveMarkdownFile(draftPath, draft, 'Record review', 'saved-sha', request)).rejects.toThrow('required review role');
    expect(updateRef).not.toHaveBeenCalled();
  });

  it('does not retry a rejected ref update when the branch head is unchanged', async () => {
    signIn('sira', ['editor', 'author']);
    updateRef.mockRejectedValueOnce({ status: 422 });
    await expect(saveMarkdownFile(draftPath, draft, 'Save', 'saved-sha')).rejects.toMatchObject({ status: 422 });
    expect(createCommit).toHaveBeenCalledWith(expect.objectContaining({ parents: [headCommit] }));
    expect(updateRef).toHaveBeenCalledTimes(1);
    expect(updateRef).toHaveBeenCalledWith(expect.objectContaining({ force: false }));
  });

  it('does not retry a validation rejection even when another writer advances the branch', async () => {
    signIn('sira', ['editor']);
    getRef.mockResolvedValueOnce({ data: { object: { sha: headCommit } } })
      .mockResolvedValue({ data: { object: { sha: 'advanced' } } });
    const rejection = Object.assign(new Error('Validation Failed'), { status: 422 });
    updateRef.mockRejectedValueOnce(rejection);
    await expect(saveMarkdownFile(draftPath, draft, 'Save', 'saved-sha')).rejects.toBe(rejection);
    expect(updateRef).toHaveBeenCalledTimes(1);
    expect(getRef).toHaveBeenCalledTimes(1);
  });

  it('retries once against the new head after an unrelated branch update', async () => {
    signIn('sira', ['editor']);
    getRef.mockResolvedValueOnce({ data: { object: { sha: headCommit } } })
      .mockResolvedValue({ data: { object: { sha: 'advanced' } } });
    updateRef.mockRejectedValueOnce({ status: 409 });
    await expect(saveAction(draftPath, draft, 'Save', 'saved-sha')).resolves.toMatchObject({ success: true });
    expect(getContent).toHaveBeenCalledWith(expect.objectContaining({ path: draftPath, ref: 'advanced' }));
    expect(createCommit).toHaveBeenLastCalledWith(expect.objectContaining({ parents: ['advanced'] }));
    expect(updateRef).toHaveBeenCalledTimes(2);
    for (const [request] of updateRef.mock.calls) {
      expect(request).toMatchObject({ force: false });
    }
  });

  it('preserves both articles and the rebuilt index when two saves race on the same branch', async () => {
    signIn('sira', ['editor', 'author']);
    const editable = proposedStatus(draft, 'drafting');
    getContent.mockImplementation(async ({ path }) => {
      if (path === draftPath) return stored(editable);
      throw { status: 404 };
    });
    const otherPath = 'editorial/mastitis.md';
    const other = editable.replaceAll('Bacteria', 'Mastitis');
    const snapshots = new Map<string, Map<string, string>>();
    const listings = new Map<string, { path: string; sha: string; type: string; mode: string }[]>();
    const blobs = new Map<string, string>();
    const commits = new Map<string, { tree: string; parent?: string }>();
    const hash = (value: unknown) => gitBlobSha(Buffer.from(JSON.stringify(value)));
    const snapshot = (files: Map<string, string>) => {
      const id = hash([...files]);
      const entries = [...files].filter(([path]) => path.startsWith('editorial/')).map(([path, content]) => {
        const sha = gitBlobSha(Buffer.from(content));
        blobs.set(sha, content);
        return { path: path.slice('editorial/'.length), sha, type: 'blob', mode: '100644' };
      }).sort((a, b) => a.path.localeCompare(b.path));
      const directory = hash(entries);
      snapshots.set(id, files);
      listings.set(directory, entries);
      listings.set(id, [{ path: 'editorial', sha: directory, type: 'tree', mode: '040000' }]);
      return { sha: id, tree: listings.get(id), truncated: false };
    };
    const initial = snapshot(new Map([[draftPath, editable], [otherPath, other]]));
    commits.set(headCommit, { tree: initial.sha });
    let head = headCommit;
    getRef.mockImplementation(async () => ({ data: { object: { sha: head } } }));
    getContent.mockImplementation(async ({ path, ref }) => {
      const content = snapshots.get(commits.get(ref)!.tree)!.get(path);
      if (content === undefined) throw { status: 404 };
      return { data: { ...stored(content, gitBlobSha(Buffer.from(content))).data, encoding: 'base64' } };
    });
    getCommit.mockImplementation(async ({ commit_sha }) => ({ data: { tree: { sha: commits.get(commit_sha)!.tree } } }));
    getTree.mockImplementation(async ({ tree_sha }) => ({ data: { tree: listings.get(tree_sha), truncated: false } }));
    getBlob.mockImplementation(async ({ file_sha }) => ({ data: { encoding: 'base64', content: Buffer.from(blobs.get(file_sha)!).toString('base64') } }));
    fetchGitHub.mockImplementation(async () => githubResult({}));
    createTree.mockImplementation(async ({ base_tree, tree }) => {
      const files = new Map(snapshots.get(base_tree)!);
      for (const entry of tree) {
        if (entry.sha === null) files.delete(entry.path);
        else files.set(entry.path, entry.content);
      }
      return { data: snapshot(files) };
    });
    createCommit.mockImplementation(async ({ tree, parents: [parent] }) => {
      const sha = hash([tree, parent]);
      commits.set(sha, { tree, parent });
      return { data: { sha } };
    });
    updateRef.mockImplementation(async ({ sha, force }) => {
      expect(force).toBe(false);
      if (commits.get(sha)!.parent !== head) throw { status: 409 };
      head = sha;
      return { data: { object: { sha } } };
    });
    const [first, second] = await Promise.all([
      saveMarkdownFile(draftPath, editable.replace('Teaching content.', 'First edit.'), 'Save', gitBlobSha(Buffer.from(editable))),
      saveMarkdownFile(otherPath, other.replace('Teaching content.', 'Second edit.'), 'Save', gitBlobSha(Buffer.from(other))),
    ]);
    const final = snapshots.get(commits.get(head)!.tree)!;
    expect(final.get(draftPath)).toBe(first.content);
    expect(final.get(otherPath)).toBe(second.content);
    expect(JSON.parse(final.get(shardPath(0))!).map((entry: { path: string }) => entry.path)).toEqual([draftPath, otherPath]);
    expect(JSON.parse(final.get(manifestPath)!).shards).toEqual([gitBlobSha(Buffer.from(final.get(shardPath(0))!))]);
    expect(updateRef).toHaveBeenCalledTimes(3);
  });

  it('allows three successive branch collisions and rebuilds against each current head', async () => {
    signIn('sira', ['editor']);
    let head = headCommit;
    let collisions = 0;
    getRef.mockImplementation(async () => ({ data: { object: { sha: head } } }));
    getCommit.mockImplementation(async ({ commit_sha }) => ({ data: { tree: { sha: `tree-${commit_sha}` } } }));
    updateRef.mockImplementation(async () => {
      if (collisions < 3) {
        head = `advance-${++collisions}`;
        throw { status: 409 };
      }
      return { data: { object: { sha: nextCommit } } };
    });
    await expect(saveAction(draftPath, draft, 'Save', 'saved-sha')).resolves.toMatchObject({ success: true });
    expect(createCommit.mock.calls.map(([params]) => params.parents)).toEqual([[headCommit], ['advance-1'], ['advance-2'], ['advance-3']]);
    expect(createTree.mock.calls.map(([params]) => params.base_tree)).toEqual(expect.arrayContaining([`tree-${headCommit}`, 'tree-advance-1', 'tree-advance-2', 'tree-advance-3']));
    expect(updateRef.mock.calls.every(([params]) => params.force === false)).toBe(true);
  });

  it('returns a busy result after the fourth rejected write instead of retrying indefinitely', async () => {
    signIn('sira', ['editor']);
    let head = headCommit;
    let collisions = 0;
    getRef.mockImplementation(async () => ({ data: { object: { sha: head } } }));
    updateRef.mockImplementation(async () => {
      head = `advance-${++collisions}`;
      throw { status: 409 };
    });
    await expect(saveAction(draftPath, draft, 'Save', 'saved-sha')).resolves.toMatchObject({ success: false, code: 'busy', error: expect.stringContaining('Studio is temporarily busy') });
    expect(updateRef).toHaveBeenCalledTimes(4);
  });

  it('preserves the other writer’s draft when the article changes during a save', async () => {
    signIn('sira', ['editor']);
    getRef.mockResolvedValueOnce({ data: { object: { sha: headCommit } } })
      .mockResolvedValue({ data: { object: { sha: 'advanced' } } });
    updateRef.mockRejectedValueOnce(Object.assign(new Error('Update is not a fast forward'), { status: 422 }));
    getContent.mockImplementation(async ({ path, ref }) => {
      if (path === draftPath) return stored(draft, ref === 'advanced' ? 'newer-draft' : 'saved-sha');
      throw { status: 404 };
    });
    await expect(saveAction(draftPath, draft, 'Save', 'saved-sha')).resolves.toMatchObject({
      success: false, code: 'article_changed', error: expect.stringContaining('Copy any unsaved edits'),
    });
    expect(updateRef).toHaveBeenCalledTimes(1);
  });

  it('confirms a save when GitHub lost the response after updating the branch', async () => {
    signIn('sira', ['editor']);
    getRef.mockResolvedValueOnce({ data: { object: { sha: headCommit } } })
      .mockResolvedValueOnce({ data: { object: { sha: nextCommit } } });
    updateRef.mockRejectedValueOnce({ status: 503 });
    await expect(saveAction(draftPath, draft, 'Save', 'saved-sha')).resolves.toMatchObject({ success: true });
    expect(updateRef).toHaveBeenCalledTimes(1);
  });

  it('confirms a lost response when another writer has already advanced beyond the committed save', async () => {
    signIn('sira', ['editor']);
    getRef.mockResolvedValueOnce({ data: { object: { sha: headCommit } } })
      .mockResolvedValueOnce({ data: { object: { sha: 'advanced' } } });
    updateRef.mockRejectedValueOnce({ status: 503 });
    compareCommits.mockResolvedValueOnce({ data: { status: 'ahead' } });
    await expect(saveAction(draftPath, draft, 'Save', 'saved-sha')).resolves.toMatchObject({ success: true });
    expect(compareCommits).toHaveBeenCalledWith(expect.objectContaining({ basehead: `${nextCommit}...advanced` }));
    expect(updateRef).toHaveBeenCalledTimes(1);
  });

  it('never replays an unconfirmed write when its commit cannot be found on the branch', async () => {
    signIn('sira', ['editor']);
    getRef.mockResolvedValueOnce({ data: { object: { sha: headCommit } } })
      .mockResolvedValueOnce({ data: { object: { sha: 'advanced' } } });
    updateRef.mockRejectedValueOnce({ status: 503 });
    compareCommits.mockResolvedValueOnce({ data: { status: 'diverged' } });
    await expect(saveAction(draftPath, draft, 'Save', 'saved-sha')).resolves.toMatchObject({ success: false, code: 'unconfirmed' });
    expect(updateRef).toHaveBeenCalledTimes(1);
  });

  it('recovers a repeated identical save from the current article and commit receipt without another write', async () => {
    signIn('sira', ['editor', 'author']);
    const editable = proposedStatus(draft, 'drafting');
    getContent.mockImplementation(async ({ path }) => {
      if (path === draftPath) return stored(editable);
      throw { status: 404 };
    });
    const proposed = editable.replace('Teaching content.', 'New teaching content.');
    const result = await saveMarkdownFile(draftPath, proposed, 'Save', 'saved-sha');
    const message = createCommit.mock.calls[0][0].message;
    expect(message).toMatch(/\nStudio-Operation: [a-f0-9]{64}$/);
    getRef.mockResolvedValue({ data: { object: { sha: nextCommit } } });
    getContent.mockImplementation(async ({ path }) => {
      if (path === draftPath) return stored(result.content, result.sha);
      throw { status: 404 };
    });
    listCommits.mockResolvedValue({ data: [{ sha: nextCommit, commit: { message } }] });
    await expect(confirmArticleSave(draftPath, proposed, 'saved-sha')).resolves.toMatchObject({ success: true, content: result.content, sha: result.sha });
    await expect(confirmArticleSave(draftPath, proposed.replace('New teaching', 'Different teaching'), 'saved-sha')).resolves.toBeNull();
    await expect(saveMarkdownFile(draftPath, proposed, 'Save', 'saved-sha')).resolves.toMatchObject({ success: true, content: result.content, sha: result.sha });
    expect(updateRef).toHaveBeenCalledTimes(1);
    await expect(saveAction(draftPath, proposed.replace('New teaching', 'Different teaching'), 'Save', 'saved-sha')).resolves.toMatchObject({ success: false, code: 'article_changed' });
    expect(updateRef).toHaveBeenCalledTimes(1);
    getContent.mockImplementation(async ({ path, ref }) => {
      if (path === draftPath) return ref === nextCommit ? stored(result.content, result.sha) : stored(result.content.replace('New teaching', 'Newer teaching'), 'newer-sha');
      throw { status: 404 };
    });
    getRef.mockResolvedValue({ data: { object: { sha: 'advanced' } } });
    await expect(confirmArticleSave(draftPath, proposed, 'saved-sha')).resolves.toBeNull();
    signIn('outsider', ['author']);
    getRef.mockResolvedValue({ data: { object: { sha: nextCommit } } });
    listCommits.mockClear();
    await expect(confirmArticleSave(draftPath, proposed, 'saved-sha')).resolves.toBeNull();
    expect(listCommits).not.toHaveBeenCalled();
    expect(updateRef).toHaveBeenCalledTimes(1);
  });

  it('recovers a repeated review submission without recording another review', async () => {
    signIn('prof', ['reviewer']);
    const result = await saveMarkdownFile(draftPath, draft, 'Review', 'saved-sha', request);
    const message = createCommit.mock.calls[0][0].message;
    getRef.mockResolvedValue({ data: { object: { sha: nextCommit } } });
    getContent.mockImplementation(async ({ path }) => {
      if (path === draftPath) return stored(result.content, result.sha);
      throw { status: 404 };
    });
    listCommits.mockResolvedValue({ data: [{ sha: nextCommit, commit: { message } }] });
    await expect(confirmArticleSave(draftPath, draft, 'saved-sha', request)).resolves.toMatchObject({ success: true, sha: result.sha });
    const recovered = await saveMarkdownFile(draftPath, draft, 'Review', 'saved-sha', request);
    expect(recovered.sha).toBe(result.sha);
    expect(matter(recovered.content).data.review_history).toHaveLength(1);
    expect(updateRef).toHaveBeenCalledTimes(1);
  });

  it('distinguishes a GitHub rate limit from repository permission failures', async () => {
    signIn('sira', ['editor']);
    getRepo.mockRejectedValueOnce({ status: 403, response: { headers: { 'x-ratelimit-remaining': '0' } } })
      .mockRejectedValueOnce({ status: 403 });
    const log = jest.spyOn(console, 'error').mockImplementation(() => {});
    try {
      await expect(saveAction(draftPath, draft, 'Save', 'saved-sha')).resolves.toMatchObject({
        success: false, error: expect.stringContaining('Wait a few minutes'),
      });
      await expect(saveAction(draftPath, draft, 'Save', 'saved-sha')).resolves.toMatchObject({
        success: false, error: expect.stringContaining('check GitHub repository access'),
      });
      expect(Octokit).toHaveBeenCalledWith(expect.objectContaining({ retry: { enabled: false }, throttle: { enabled: false } }));
      expect(updateRef).not.toHaveBeenCalled();
    } finally {
      log.mockRestore();
    }
  });

  it('reads an existing article from its Git blob when the Contents API omits its bytes', async () => {
    signIn('sira', ['editor']);
    const sha = gitBlobSha(Buffer.from(draft));
    getContent.mockResolvedValueOnce({ data: { type: 'file', encoding: 'none', content: '', sha } });
    getBlob.mockResolvedValueOnce({ data: { encoding: 'base64', content: Buffer.from(draft).toString('base64') } });
    await expect(getMarkdownFile(draftPath)).resolves.toMatchObject({ content: draft, sha, isStaged: true });
    expect(getBlob).toHaveBeenCalledWith(expect.objectContaining({ file_sha: sha }));
  });

  it('uses a pinned Git blob when GraphQL truncates another draft during an index rebuild', async () => {
    signIn('sira', ['editor']);
    const other = matter.stringify('# Other\n', { title: 'Other draft' });
    const sha = gitBlobSha(Buffer.from(other));
    getTree.mockImplementationOnce(async ({ tree_sha }) => {
      expect(tree_sha).toBe('editorial');
      const [{ tree: [staged] }] = createTree.mock.calls[0];
      return { data: { tree: [
        { path: 'bacteria.md', sha: gitBlobSha(Buffer.from(staged.content)), mode: '100644', type: 'blob' },
        { path: 'other.md', sha, mode: '100644', type: 'blob' },
      ] } };
    });
    fetchGitHub.mockResolvedValueOnce(githubResult({ a0: { text: 'partial', isTruncated: true } }));
    getBlob.mockResolvedValueOnce({ data: { encoding: 'base64', content: Buffer.from(other).toString('base64') } });
    await expect(saveAction(draftPath, draft, 'Save', 'saved-sha')).resolves.toMatchObject({ success: true });
    expect(getBlob).toHaveBeenCalledWith(expect.objectContaining({ file_sha: sha }));
    expect(createTree).toHaveBeenLastCalledWith(expect.objectContaining({
      tree: expect.arrayContaining([expect.objectContaining({ path: shardPath(0), content: expect.stringContaining('Other draft') })]),
    }));
  });

  it('records the qualified reviewer on the server and publishes the saved approval', async () => {
    signIn('sira', ['editor', 'author']);
    const qualifications = { verifiedMD: true, specialties: ['Internal Medicine'] };
    getUser.mockResolvedValue({
      publicMetadata: { roles: ['reviewer'] },
      privateMetadata: { thaiomlCredentials: qualifications, unrelated: 'Private profile data' },
    });
    const result = await saveMarkdownFile(draftPath, draft, 'Record review', 'saved-sha', request);
    expect(result.sha).toBe(gitBlobSha(Buffer.from(result.content)));
    expect(createBlob).not.toHaveBeenCalled();
    expect(createTree).toHaveBeenNthCalledWith(1, expect.objectContaining({ tree: [
      { path: draftPath, mode: '100644', type: 'blob', content: result.content },
    ] }));
    expect(getTree.mock.calls.map(([{ tree_sha }]) => tree_sha)).toEqual(['editorial']);
    expect(matter(result.content).data).toMatchObject({
      reviewers: ['user_prof'], review_status: 'approved',
      review_history: [{ reviewer: 'user_prof', recorded_by: 'user_sira', qualifications }],
      reviewer_qualifications: { user_prof: qualifications },
    });
    expect(result.content).not.toContain('Private profile data');
    expect(createTree).toHaveBeenCalledWith(expect.objectContaining({ repo: 'private-drafts', base_tree: 'next-tree', tree: [
      expect.objectContaining({ path: shardPath(0), content: expect.stringContaining('"review_status":"approved"') }),
      expect.objectContaining({ path: manifestPath }),
    ] }));
    expect(getUser).toHaveBeenCalledWith('user_prof');

    getUserList.mockImplementation(async ({ userId }) => ({ data: userId.map((id: string) => ({ id, fullName: id })) }));
    getContent.mockImplementation(async ({ path }) => {
      if (path.endsWith('.md')) return stored(result.content, 'next-sha');
      throw { status: 404 };
    });
    getUser.mockResolvedValue({
      publicMetadata: { roles: ['reviewer'] },
      privateMetadata: { thaiomlCredentials: { verifiedMD: true, specialties: ['Cardiology'] } },
    });
    const published = await moveMarkdownFile(draftPath, articlePath, proposedStatus(result.content, 'published'), 'Publish', 'next-sha', 'next-sha', undefined, publication);
    expect(matter(published.content).data).toMatchObject({
      review_status: 'published', reviewers: ['user_prof'], reviewer_qualifications: { user_prof: qualifications },
    });
    expect(createTree).toHaveBeenCalledWith(expect.objectContaining({ repo: 'private-drafts', tree: [
      { path: articlePath, mode: '100644', type: 'blob', content: published.content },
      { path: draftPath, mode: '100644', type: 'blob', sha: null },
    ] }));
    expect(updateRef).toHaveBeenCalledTimes(2);
    expect(updateRef).toHaveBeenLastCalledWith(expect.objectContaining({ repo: 'private-drafts', ref: 'heads/editorial', force: false }));
    expect(create).not.toHaveBeenCalled();
  });

  it('rejects a saved revision atomically with its private images and leaves the published article untouched', async () => {
    signIn('sira', ['editor']);
    getContent.mockImplementation(async ({ path }) => {
      if (path === draftPath) return stored(draft);
      if (path === articlePath) return stored(proposedStatus(draft, 'published'), 'public-sha');
      if (path === 'media/editorial/bacteria') return { data: [{ type: 'file', name: imageId }] };
      throw { status: 404 };
    });
    await rejectArticleRevision(draftPath, 'saved-sha', 'public-sha');
    expect(createTree).toHaveBeenNthCalledWith(1, expect.objectContaining({ tree: [
      { path: draftPath, mode: '100644', type: 'blob', sha: null },
      { path: imageFile, mode: '100644', type: 'blob', sha: null },
    ] }));
    expect(createCommit).toHaveBeenCalledWith(expect.objectContaining({ message: expect.stringContaining('Reject revision') }));
    expect(updateRef).toHaveBeenCalledTimes(1);
    expect(updateRef).toHaveBeenCalledWith(expect.objectContaining({ force: false }));
  });

  it('prevents authors, stale drafts and unpublished articles from being rejected', async () => {
    signIn('sira', ['author']);
    await expect(rejectArticleRevision(draftPath, 'saved-sha', 'public-sha')).rejects.toThrow('Only an editor');
    signIn('sira', ['editor']);
    await expect(rejectArticleRevision(draftPath, 'old-sha', 'public-sha')).rejects.toThrow('Reload');
    await expect(rejectArticleRevision(draftPath, 'saved-sha', 'public-sha')).rejects.toThrow('published article');
    expect(updateRef).not.toHaveBeenCalled();
  });

  it('retains the approved draft if the atomic publication fails', async () => {
    signIn('prof', ['reviewer']);
    const approved = await saveMarkdownFile(draftPath, draft, 'Record review', 'saved-sha', request);
    signIn('sira', ['editor', 'author']);
    getUserList.mockImplementation(async ({ userId }) => ({ data: userId.map((id: string) => ({ id, fullName: id })) }));
    getContent.mockImplementation(async ({ path }) => {
      if (path.endsWith('.md')) return stored(approved.content, 'next-sha');
      throw { status: 404 };
    });
    createTree.mockRejectedValueOnce(new Error('GitHub unavailable'));
    await expect(moveMarkdownFile(draftPath, articlePath, proposedStatus(approved.content, 'published'), 'Publish', 'next-sha', 'next-sha', undefined, publication)).rejects.toThrow('GitHub unavailable');
    expect(updateRef.mock.calls.filter(([params]) => params.repo === 'private-drafts')).toHaveLength(1);
  });

  it('rejects a changed publication destination across both automatic and manual retries', async () => {
    signIn('sira', ['admin']);
    let head = headCommit;
    getRef.mockImplementation(async () => ({ data: { object: { sha: head } } }));
    getContent.mockImplementation(async ({ path, ref }) => {
      if (path === draftPath) return stored(draft);
      if (path === articlePath) {
        const before = ref === headCommit;
        return stored(proposedStatus(draft.replace('Teaching content.', before ? 'Previous version.' : 'Published correction.'), 'published'),
          before ? 'old-publication' : 'corrected-publication');
      }
      throw { status: 404 };
    });
    const loaded = await getMarkdownFile(draftPath);
    expect(loaded).toMatchObject({ sha: 'saved-sha', publishedSha: 'old-publication' });
    updateRef.mockImplementationOnce(async () => {
      head = 'advanced';
      throw { status: 409 };
    });
    const publish = () => publishAction(draftPath, articlePath, proposedStatus(draft, 'published'), 'Publish', loaded.sha, loaded.publishedSha ?? null, overridePublication);
    await expect(publish()).resolves.toMatchObject({ success: false, code: 'publication_changed' });
    await expect(publish()).resolves.toMatchObject({ success: false, code: 'publication_changed' });
    expect(updateRef).toHaveBeenCalledTimes(1);
  });

  it('recovers an identical publication after the draft is removed', async () => {
    signIn('sira', ['admin']);
    const content = proposedStatus(draft, 'published');
    const result = await moveMarkdownFile(draftPath, articlePath, content, 'Publish', 'saved-sha', null, undefined, overridePublication);
    const message = createCommit.mock.calls[0][0].message;
    getRef.mockResolvedValue({ data: { object: { sha: nextCommit } } });
    getContent.mockImplementation(async ({ path }) => {
      if (path === articlePath) return stored(result.content, result.sha);
      throw { status: 404 };
    });
    listCommits.mockResolvedValue({ data: [{ sha: nextCommit, commit: { message } }] });
    await expect(confirmArticleSave(draftPath, content, 'saved-sha', undefined, { expectedSha: null, ...overridePublication })).resolves.toMatchObject({ success: true, content: result.content, sha: result.sha });
    await expect(confirmArticleSave(draftPath, content, 'saved-sha', undefined, {
      ...overridePublication, expectedSha: null, authorContribution: { weight: 0.5 },
    })).resolves.toBeNull();
    await expect(publishAction(draftPath, articlePath, content, 'Publish', 'saved-sha', null, overridePublication)).resolves.toMatchObject({
      success: true, content: result.content, sha: result.sha,
    });
    expect(updateRef).toHaveBeenCalledTimes(1);
  });

  it('rejects publishing without a saved approval before writing to a branch', async () => {
    signIn('sira', ['editor', 'author']);
    await expect(moveMarkdownFile(draftPath, articlePath, proposedStatus(draft, 'published'), 'Publish', 'saved-sha', null)).rejects.toThrow('approved revision');
    expect(createRef).not.toHaveBeenCalled();
    expect(updateRef).not.toHaveBeenCalled();
  });

  it('returns actionable validation and upstream failures through the publication action', async () => {
    signIn('sira', ['editor', 'author']);
    const proposed = proposedStatus(draft, 'published');
    await expect(publishAction(draftPath, articlePath, proposed, 'Publish', 'saved-sha', null, publication)).resolves.toEqual({
      success: false, error: 'Publish only a saved approved revision.',
    });

    const approved = proposedStatus(draft, 'approved');
    getContent.mockImplementation(async ({ path }) => {
      if (path.endsWith('.md')) return stored(approved);
      throw { status: 404 };
    });
    updateRef.mockRejectedValueOnce(Object.assign(new Error('private upstream details'), { status: 422 }));
    const log = jest.spyOn(console, 'error').mockImplementation(() => {});
    try {
      const result = await publishAction(draftPath, articlePath, proposedStatus(approved, 'published'), 'Publish', 'saved-sha', 'saved-sha', publication);
      expect(result).toMatchObject({ success: false, error: expect.stringContaining('check the editorial branch rules') });
      expect(result).not.toHaveProperty('content');
      expect(JSON.stringify(result)).not.toContain('private upstream details');
      expect(log).toHaveBeenCalledWith('Studio mutation failed', expect.objectContaining({ stage: 'update the editorial branch', status: 422, reference: expect.any(String) }));
      expect(create).not.toHaveBeenCalled();
      expect(updateRef.mock.calls.every(([params]) => params.repo === 'private-drafts')).toBe(true);
    } finally {
      log.mockRestore();
    }
  });

  it.each([
    'articles/../outside.md',
    'articles/bacteria.mdx',
    '.github/workflows/test.yml',
    'articles/different.md',
  ])('rejects a publication destination outside the exact article path: %s', async destination => {
    signIn('sira', ['admin']);
    await expect(publishAction(draftPath, destination, proposedStatus(draft, 'published'), 'Publish', 'saved-sha', null)).resolves.toMatchObject({ success: false, error: expect.stringMatching(/Invalid (article path|publication destination)/) });
    expect(Octokit).not.toHaveBeenCalled();
  });

  it('publishes an editorially approved article without reviewer credit', async () => {
    signIn('sira', ['editor', 'author']);
    const approved = await saveMarkdownFile(draftPath, draft, 'Approve', 'saved-sha', { action: 'approve' });
    expect(matter(approved.content).data).toMatchObject({ review_status: 'approved', reviewers: [], student_reviewers: [], review_history: [] });
    getUserList.mockImplementation(async ({ userId }) => ({ data: userId.map((id: string) => ({ id, fullName: id })) }));
    getContent.mockImplementation(async ({ path }) => {
      if (path.endsWith('.md')) return stored(approved.content, 'next-sha');
      throw { status: 404 };
    });
    const authorContribution = { weight: 3, rationale: '  Substantial coverage across several distinct areas.  ' } as const;
    const content = proposedStatus(approved.content, 'published');
    await expect(moveMarkdownFile(draftPath, articlePath, content, 'Publish', 'next-sha', 'next-sha')).rejects.toThrow('contribution weight');
    await expect(moveMarkdownFile(draftPath, articlePath, content, 'Publish', 'next-sha', 'next-sha',
      undefined, { authorContribution: { weight: 3 } })).rejects.toThrow('rationale');
    const injected = matter.stringify(matter(content).content, { ...matter(content).data, author_contribution: authorContribution });
    await expect(moveMarkdownFile(draftPath, articlePath, injected, 'Publish', 'next-sha', 'next-sha',
      undefined, publication)).rejects.toThrow('Set the author contribution weight when publishing.');
    const published = await moveMarkdownFile(draftPath, articlePath, content, 'Publish', 'next-sha', 'next-sha',
      undefined, { authorContribution });
    expect(matter(published.content).data).toMatchObject({ review_status: 'published', reviewers: [], student_reviewers: [], review_history: [],
      author_contribution: { weight: 3, rationale: authorContribution.rationale.trim() },
    });
    expect(matter(published.content).data.last_medical_review).toBeUndefined();
    expect(create).not.toHaveBeenCalled();
    expect(updateRef).toHaveBeenLastCalledWith(expect.objectContaining({ repo: 'private-drafts', ref: 'heads/editorial', force: false }));
  });

  function publishedTree(...names: string[]) {
    getTree
      .mockResolvedValueOnce({ data: { tree: [{ path: 'articles', type: 'tree', sha: treeOid }] } })
      .mockResolvedValueOnce({ data: { tree: names.map(path => ({ path, type: 'blob', mode: '100644', sha: 'b'.repeat(40) })) } });
  }

  it.each([{ snomed_id: ' 195967001 ' }, { id: 195967001 }])('blocks a cross-slug duplicate from published metadata %j', async metadata => {
    signIn('sira', ['admin']);
    publishedTree('asthma.md');
    fetchGitHub.mockResolvedValueOnce(githubResult({
      a0: { text: matter.stringify('Published content', { ...metadata, review_status: 'published' }), isTruncated: false },
    }));
    const proposed = matter.stringify(matter(draft).content, { ...matter(draft).data, review_status: 'published', snomed_id: '195967001' });
    getContent.mockImplementation(async ({ path }) => {
      if (path === draftPath) return stored(proposedStatus(proposed, 'approved'));
      throw { status: 404 };
    });
    await expect(publishAction(draftPath, articlePath, proposed, 'Publish', 'saved-sha', null, publication)).resolves.toMatchObject({
      success: false, error: expect.stringMatching(/195967001.*articles\/asthma\.md.*Revise the existing article/),
    });
    expect(getCommit).toHaveBeenCalledWith(expect.objectContaining({ commit_sha: headCommit }));
    expect(getTree).toHaveBeenNthCalledWith(1, expect.objectContaining({ tree_sha: 'parent-tree' }));
    expect(createBlob).not.toHaveBeenCalled();
    expect(createTree).not.toHaveBeenCalled();
    expect(updateRef).not.toHaveBeenCalled();
  });

  it('blocks a duplicate by immutable blob even after the published file is renamed', async () => {
    signIn('sira', ['admin']);
    getTree.mockResolvedValueOnce({ data: { tree: [{ path: 'articles', type: 'tree', sha: treeOid }] } })
      .mockResolvedValueOnce({ data: { tree: [{ path: 'renamed.md', type: 'blob', mode: '100644', sha: 'f'.repeat(40) }] } });
    const proposed = matter.stringify('', { review_status: 'published', snomed_id: '195967001' });
    await expect(commitEditorialFiles(mockClient as unknown as Octokit, { owner: 'test-owner', repo: 'private-drafts' }, headCommit,
      [{ path: articlePath, content: proposed }], 'Publish', { name: 'Editor', email: 'editor@example.com' }))
      .rejects.toThrow('already published in articles/renamed.md');
    expect(fetchGitHub).not.toHaveBeenCalled();
    expect(createTree).not.toHaveBeenCalled();
  });

  it('allows a same-slug revision to retain its published concept', async () => {
    signIn('sira', ['admin']);
    publishedTree('bacteria.md');
    getContent.mockImplementation(async ({ path }) => {
      if (path === draftPath) return stored(proposedStatus(proposed, 'approved'));
      if (path === articlePath) return stored(proposedStatus(proposed, 'published'), 'published-sha');
      throw { status: 404 };
    });
    const proposed = matter.stringify(matter(draft).content, { ...matter(draft).data, review_status: 'published', id: 195967001 });
    await expect(publishAction(draftPath, articlePath, proposed, 'Publish', 'saved-sha', 'published-sha', publication)).resolves.toMatchObject({ success: true });
    expect(fetchGitHub).not.toHaveBeenCalled();
    expect(updateRef).toHaveBeenCalledWith(expect.objectContaining({ force: false }));
  });

  it('stops before staging when a published article blob is unavailable', async () => {
    signIn('sira', ['admin']);
    publishedTree('asthma.md');
    fetchGitHub.mockResolvedValueOnce(githubResult({ a0: null }));
    getBlob.mockRejectedValueOnce({ status: 503 });
    const proposed = matter.stringify(matter(draft).content, { ...matter(draft).data, review_status: 'published', snomed_id: '195967001' });
    getContent.mockImplementation(async ({ path }) => {
      if (path === draftPath) return stored(proposedStatus(proposed, 'approved'));
      throw { status: 404 };
    });
    const log = jest.spyOn(console, 'error').mockImplementation(() => {});
    try {
      await expect(publishAction(draftPath, articlePath, proposed, 'Publish', 'saved-sha', null, publication)).resolves.toMatchObject({
        success: false, error: expect.stringContaining('Could not check the published SNOMED CT concepts'),
      });
      expect(getBlob).toHaveBeenCalledWith(expect.objectContaining({ file_sha: 'b'.repeat(40) }));
      expect(createTree).not.toHaveBeenCalled();
      expect(updateRef).not.toHaveBeenCalled();
    } finally {
      log.mockRestore();
    }
  });

  it.each(['admin', 'editor_in_chief'])('lets %s publish directly from a saved draft with an assigned author', async role => {
    signIn('sira', [role]);
    const proposed = proposedStatus(draft, 'published');
    await expect(moveMarkdownFile(draftPath, articlePath, proposed, 'Publish', 'stale-sha', null)).rejects.toThrow('Reload');
    expect(updateRef).not.toHaveBeenCalled();
    const published = await moveMarkdownFile(draftPath, articlePath, proposed, 'Publish', 'saved-sha', null, undefined, overridePublication);
    expect(matter(published.content).data).toMatchObject({ review_status: 'published', reviewers: [], review_history: [] });
    expect(updateRef).toHaveBeenCalledTimes(1);
  });

  it('loads a published article into a new editorial revision without permitting a review before staging', async () => {
    signIn('sira', ['editor', 'author']);
    getUserList.mockImplementation(async ({ userId }) => ({ data: userId.map((id: string) => ({ id, fullName: id })) }));
    getContent.mockImplementation(async ({ repo, ref, path }) => {
      if (repo === 'private-drafts' && ref === headCommit && path === articlePath) return stored(proposedStatus(draft, 'published'), 'main-sha');
      throw { status: 404 };
    });
    const source = await getMarkdownFile(draftPath);
    expect(source).toMatchObject({ sha: 'main-sha', isStaged: false, forbidden: false });
    expect(matter(source.content!).data.review_status).toBe('drafting');
    await expect(saveMarkdownFile(draftPath, source.content!, 'Review', 'main-sha', request)).rejects.toThrow('Save the editorial draft');
    getContent.mockClear();
    const partial = await snapshotResult(null, null).json();
    fetchDraftSnapshot.mockResolvedValueOnce(Response.json({
      ...partial, errors: [{ type: 'NOT_FOUND', path: ['repository', 'ref', 'target', 'draft'] }],
    }));
    const staged = await saveMarkdownFile(draftPath, source.content!, 'Stage', 'main-sha', { action: 'start_revision' });
    expect(getContent).toHaveBeenCalledTimes(1);
    expect(getContent).toHaveBeenCalledWith(expect.objectContaining({ path: articlePath, ref: headCommit }));
    expect(createTree).toHaveBeenCalledWith(expect.objectContaining({ repo: 'private-drafts', tree: [
      expect.objectContaining({ path: draftPath, content: staged.content }),
    ] }));
  });

  it('authorizes private uploads and prevents client-forged media ownership', async () => {
    const editable = proposedStatus(draft, 'drafting');
    getContent.mockImplementation(async ({ path }) => {
      if (path === draftPath) return stored(editable);
      throw { status: 404 };
    });
    const form = new FormData();
    form.set('rightsConfirmed', 'true');
    form.set('file', new File([imageBytes], 'figure.png', { type: 'image/png' }));
    signIn('prof', ['reviewer']);
    await expect(uploadArticleMedia(draftPath, 'saved-sha', form)).rejects.toThrow('active author may manage images');
    expect(createBlob).not.toHaveBeenCalled();
    signIn('sira', ['author']);
    await expect(uploadArticleMedia(draftPath, 'stale-sha', form)).rejects.toThrow('Reload');
    const parsed = matter(editable);
    const forged = matter.stringify(imageBody, { ...parsed.data, media_inventory: { [imageId]: 'available' } });
    await expect(saveMarkdownFile(draftPath, forged, 'Save', 'saved-sha')).rejects.toThrow('missing');
    const result = await uploadArticleMedia(draftPath, 'saved-sha', form);
    expect(result.src).toBe(mediaPath('bacteria', imageId));
    expect(matter(result.content).data.media_inventory).toEqual({ [imageId]: 'available' });
    expect(matter(result.content).content).toBe(parsed.content);
    expect(createTree).toHaveBeenCalledWith(expect.objectContaining({ repo: 'private-drafts', base_tree: 'parent-tree', tree: [
      { path: draftPath, mode: '100644', type: 'blob', content: result.content },
      { path: imageFile, mode: '100644', type: 'blob', sha: gitBlobSha(imageBytes) },
    ] }));
    expect(updateRef).toHaveBeenCalledWith(expect.objectContaining({ repo: 'private-drafts', ref: 'heads/editorial', force: false }));
    getUserList.mockImplementation(async ({ userId }) => ({ data: userId.map((id: string) => ({ id, fullName: id })) }));
    getContent.mockImplementation(async ({ path }) => path === imageFile ? imageRecord : stored(result.content, result.sha));
    expect(await readArticleMedia('bacteria', imageId)).toMatchObject({ bytes: imageBytes, type: 'image/png' });
    signIn('other', ['author']);
    expect(await readArticleMedia('bacteria', imageId)).toBeNull();
  });

  it('removes an unused image and inventory entry together, without deleting public history', async () => {
    signIn('sira', ['author']);
    const data = { ...matter(draft).data, review_status: 'drafting', media_inventory: { [imageId]: 'available' } };
    getContent.mockResolvedValue(stored(matter.stringify(imageBody, data)));
    await expect(removeArticleMedia(draftPath, 'saved-sha', imageId)).rejects.toThrow('Remove the image');
    expect(updateRef).not.toHaveBeenCalled();
    getUserList.mockImplementation(async ({ userId }) => ({ data: userId.map((id: string) => ({ id, fullName: id })) }));
    getContent.mockImplementation(async ({ path }) => path === imageFile ? imageRecord : stored(matter.stringify('Teaching content.\n', data)));
    const removed = await removeArticleMedia(draftPath, 'saved-sha', imageId);
    expect(matter(removed.content).data.media_inventory).toBeUndefined();
    expect(createTree).toHaveBeenCalledWith(expect.objectContaining({ repo: 'private-drafts', tree: [
      { path: draftPath, mode: '100644', type: 'blob', content: removed.content },
      { path: imageFile, mode: '100644', type: 'blob', sha: null },
    ] }));
    expect(updateRef.mock.calls.every(([params]) => params.repo === 'private-drafts' && !params.force)).toBe(true);
  });

  it('atomically publishes only approved images and prunes obsolete copies', async () => {
    const content = matter.stringify(imageBody, { ...matter(draft).data, media_inventory: { [imageId]: 'available' } });
    getContent.mockResolvedValue(stored(content));
    signIn('prof', ['reviewer']);
    const approved = await saveMarkdownFile(draftPath, content, 'Review', 'saved-sha', request);
    getUserList.mockImplementation(async ({ userId }) => ({ data: userId.map((id: string) => ({ id, fullName: id })) }));
    getContent.mockImplementation(async ({ path, repo }) => {
      if (path === draftPath) return stored(approved.content, 'next-sha');
      if (repo === 'private-drafts' && path === imageFile) return imageRecord;
      if (path === 'media/editorial/bacteria') return { data: [{ name: imageId, type: 'file' }] };
      if (path === 'media/articles/bacteria') return { data: [{ name: obsoleteId, type: 'file' }] };
      throw { status: 404 };
    });
    signIn('sira', ['editor']);
    const published = await moveMarkdownFile(draftPath, articlePath, proposedStatus(approved.content, 'published'), 'Publish', 'next-sha', null, undefined, publication);
    expect(createBlob).not.toHaveBeenCalled();
    expect(matter(published.content).data.media_inventory).toEqual({ [imageId]: 'retained' });
    expect(createTree).toHaveBeenCalledWith(expect.objectContaining({ repo: 'private-drafts', tree: [
      { path: articlePath, mode: '100644', type: 'blob', content: published.content },
      { path: draftPath, mode: '100644', type: 'blob', sha: null },
      { path: publicImage, mode: '100644', type: 'blob', sha: gitBlobSha(imageBytes) },
      { path: publicMediaFile('bacteria', obsoleteId), mode: '100644', type: 'blob', sha: null },
      { path: imageFile, mode: '100644', type: 'blob', sha: null },
    ] }));
    expect(updateRef).toHaveBeenCalledTimes(2);
    expect(create).not.toHaveBeenCalled();
  });

  it('does not retry a media commit rejected with an unchanged branch head', async () => {
    signIn('sira', ['author']);
    const editable = proposedStatus(draft, 'drafting');
    getContent.mockImplementation(async ({ path }) => {
      if (path === draftPath) return stored(editable);
      throw { status: 404 };
    });
    const form = new FormData();
    form.set('rightsConfirmed', 'true');
    form.set('file', new File([imageBytes], 'figure.png', { type: 'image/png' }));
    updateRef.mockRejectedValueOnce({ status: 422 });
    await expect(uploadArticleMedia(draftPath, 'saved-sha', form)).rejects.toMatchObject({ status: 422 });
    expect(updateRef).toHaveBeenCalledTimes(1);
    expect(updateRef).toHaveBeenCalledWith(expect.objectContaining({ force: false }));
  });

  it.each(['upload', 'remove'])('returns an article conflict when publication removes the draft during image %s', async operation => {
    signIn('sira', ['author']);
    jest.mocked(auth).mockResolvedValue({ userId: 'user_sira' } as Awaited<ReturnType<typeof auth>>);
    const editable = proposedStatus(draft, 'drafting');
    const saved = operation === 'remove' ? matter.stringify(matter(editable).content, { ...matter(editable).data, media_inventory: { [imageId]: 'available' } }) : editable;
    getContent.mockImplementation(async ({ path, ref }) => {
      if (path === draftPath && ref === headCommit) return stored(saved);
      if (path === articlePath && ref === 'advanced') return stored(proposedStatus(draft, 'published'), 'published-sha');
      if (path === imageFile && operation === 'remove') return imageRecord;
      throw { status: 404 };
    });
    let head = headCommit;
    getRef.mockImplementation(async () => ({ data: { object: { sha: head } } }));
    updateRef.mockImplementationOnce(async () => {
      head = 'advanced';
      throw { status: 409 };
    });
    if (operation === 'upload') {
      const form = new FormData();
      form.set('rightsConfirmed', 'true');
      form.set('file', new File([imageBytes], 'figure.png', { type: 'image/png' }));
      form.set('filePath', draftPath);
      form.set('expectedSha', 'saved-sha');
      const response = await uploadMediaRoute(new Request('https://example.com/api/media', {
        method: 'POST', headers: { origin: 'https://example.com' }, body: form,
      }));
      expect(response.status).toBe(409);
      await expect(response.json()).resolves.toMatchObject({ code: 'article_changed' });
    } else {
      await expect(removeMediaAction(draftPath, 'saved-sha', imageId)).resolves.toMatchObject({ success: false, code: 'article_changed' });
    }
    expect(updateRef).toHaveBeenCalledTimes(1);
  });

  it.each(['upload', 'remove', 'publish'] as const)('retries %s against a newer branch head while preserving the atomic changes', async operation => {
    signIn('sira', ['admin', 'author']);
    const form = new FormData();
    form.set('rightsConfirmed', 'true');
    form.set('file', new File([imageBytes], 'figure.png', { type: 'image/png' }));
    const editable = proposedStatus(draft, 'drafting');
    const saved = operation === 'remove' ? matter.stringify(matter(editable).content, { ...matter(editable).data, media_inventory: { [imageId]: 'available' } })
      : operation === 'publish' ? draft : editable;
    getContent.mockImplementation(async ({ path }) => {
      if (path === draftPath) return stored(saved);
      if (operation === 'remove' && path === imageFile) return imageRecord;
      throw { status: 404 };
    });
    getRef.mockResolvedValueOnce({ data: { object: { sha: headCommit } } })
      .mockResolvedValue({ data: { object: { sha: 'advanced' } } });
    updateRef.mockRejectedValueOnce({ status: 409 });
    const result = operation === 'upload' ? await uploadArticleMedia(draftPath, 'saved-sha', form)
      : operation === 'remove' ? await removeArticleMedia(draftPath, 'saved-sha', imageId)
        : await moveMarkdownFile(draftPath, articlePath, proposedStatus(draft, 'published'), 'Publish', 'saved-sha', null, undefined, overridePublication);
    const expected = operation === 'upload' ? { path: imageFile, sha: gitBlobSha(imageBytes) }
      : { path: operation === 'remove' ? imageFile : draftPath, sha: null };
    expect(createTree).toHaveBeenCalledWith(expect.objectContaining({ tree: expect.arrayContaining([expect.objectContaining(expected)]) }));
    expect(result.sha).toBe(gitBlobSha(Buffer.from(result.content)));
    expect(createCommit.mock.calls.map(([params]) => params.parents)).toEqual([[headCommit], ['advanced']]);
    expect(updateRef.mock.calls.every(([params]) => params.force === false)).toBe(true);
  });
});

jest.mock('server-only', () => ({}), { virtual: true });
