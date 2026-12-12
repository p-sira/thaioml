/** @jest-environment node */
import { clerkClient, currentUser } from '@clerk/nextjs/server';
import { Octokit } from 'octokit';
import matter from 'gray-matter';
import { getMarkdownFile, listEditorialArticles, moveMarkdownFile, saveMarkdownFile, uploadArticleMedia, removeArticleMedia, readArticleMedia } from '@/app/actions/github';
import { inspectImage } from '@/lib/image-bytes';
import { gitBlobSha } from '@/lib/github-media';
import { mediaPath, privateMediaFile, publicMediaFile } from '@/lib/article-media';
import { isArticleAssignedTo } from '@/lib/editorial';

jest.mock('@clerk/nextjs/server', () => ({ currentUser: jest.fn(), clerkClient: jest.fn() }));
jest.mock('octokit', () => ({ Octokit: jest.fn() }));

const draftPath = 'webapp/content/docs/editorial/bacteria.md';
const articlePath = 'webapp/content/docs/articles/bacteria.md';
const imageBytes = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+aX1sAAAAASUVORK5CYII=', 'base64');
const imageId = inspectImage(imageBytes).id;
const imageFile = privateMediaFile('bacteria', imageId);
const publicImage = publicMediaFile('bacteria', imageId);
const imageRecord = { data: { type: 'file', encoding: 'base64', size: imageBytes.length, content: imageBytes.toString('base64'), sha: gitBlobSha(imageBytes) } };
const obsoleteId = 'b'.repeat(64) + '.png';
const imageBody = `![Gram stain](${mediaPath('bacteria', imageId)} "Original image; creator; license")\n`;
const draft = matter.stringify('# Bacteria\n\nTeaching content.\n', {
  title: 'Bacteria', active_author: 'sira', authors: ['sira'], assigned_student_reviewers: ['kk'],
  assigned_reviewers: ['prof'], review_status: 'in_review',
});
const getContent = jest.fn();
const getRepo = jest.fn();
const createOrUpdateFileContents = jest.fn();
const getRef = jest.fn();
const getTree = jest.fn();
const graphql = jest.fn();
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
const mockClient = { graphql, rest: { repos: { get: getRepo, getContent, createOrUpdateFileContents },
  git: { getRef, getTree, createRef, getCommit, createBlob, createTree, createCommit, updateRef, getBlob }, pulls: { list, create, requestReviewers } } };
const stored = (content: string, sha = 'saved-sha') => ({
  data: { type: 'file', content: Buffer.from(content).toString('base64'), sha },
});
const proposedStatus = (content: string, review_status: string) => {
  const parsed = matter(content, {});
  return matter.stringify(parsed.content, { ...parsed.data, review_status });
};
const request = { kind: 'professional' as const, reviewer: 'prof', confirmed: true as const };

function signIn(username: string, roles: string[]) {
  jest.mocked(currentUser).mockResolvedValue({
    username, publicMetadata: { roles }, firstName: username, lastName: '', emailAddresses: [],
  } as unknown as Awaited<ReturnType<typeof currentUser>>);
}

describe('Editorial server actions', () => {
  const originalToken = process.env.THAIOML_BOT_GITHUB_TOKEN;
  const originalRepository = process.env.THAIOML_EDITORIAL_REPOSITORY;
  beforeEach(() => {
    jest.resetAllMocks();
    process.env.THAIOML_BOT_GITHUB_TOKEN = 'test-token';
    process.env.THAIOML_EDITORIAL_REPOSITORY = 'test-owner/private-drafts';
    getRepo.mockResolvedValue({ data: { private: true, visibility: 'private' } });
    getRef.mockResolvedValue({ data: { object: { sha: 'commit' } } });
    jest.mocked(Octokit).mockImplementation(() => mockClient as unknown as Octokit);
    jest.mocked(clerkClient).mockResolvedValue({ users: { getUserList } } as unknown as Awaited<ReturnType<typeof clerkClient>>);
    getContent.mockImplementation(async ({ path }) => {
      if (path.endsWith('.md')) return stored(draft);
      throw { status: 404 };
    });
    getCommit.mockResolvedValue({ data: { tree: { sha: 'parent-tree' } } });
    createBlob.mockImplementation(async ({ content }) => ({ data: { sha: gitBlobSha(Buffer.from(content, 'base64')) } }));
    createTree.mockResolvedValue({ data: { sha: 'next-tree' } });
    createCommit.mockResolvedValue({ data: { sha: 'next-commit' } });
    updateRef.mockResolvedValue({ data: { object: { sha: 'next-commit' } } });
    createOrUpdateFileContents.mockResolvedValue({ data: { content: { sha: 'next-sha' } } });
  });
  afterAll(() => {
    if (originalToken === undefined) delete process.env.THAIOML_BOT_GITHUB_TOKEN;
    else process.env.THAIOML_BOT_GITHUB_TOKEN = originalToken;
    if (originalRepository === undefined) delete process.env.THAIOML_EDITORIAL_REPOSITORY;
    else process.env.THAIOML_EDITORIAL_REPOSITORY = originalRepository;
  });

  it('rejects anonymous and non-editorial accounts before accessing GitHub', async () => {
    jest.mocked(currentUser).mockResolvedValue(null);
    await expect(saveMarkdownFile(draftPath, draft, 'Save', 'saved-sha')).rejects.toThrow('Unauthorized');
    signIn('reader', []);
    await expect(getMarkdownFile(draftPath)).rejects.toThrow('Forbidden');
    expect(Octokit).not.toHaveBeenCalled();
  });

  it('blocks unassigned users from reading or mutating a draft', async () => {
    signIn('outsider', ['reviewer']);
    await expect(getMarkdownFile(draftPath)).resolves.toMatchObject({ content: null, forbidden: true });
    await expect(saveMarkdownFile(draftPath, draft, 'Save', 'saved-sha')).rejects.toThrow('not assigned');
    expect(createRef).not.toHaveBeenCalled();
    expect(createOrUpdateFileContents).not.toHaveBeenCalled();
  });

  it('fails closed when private storage is missing, public, or inaccessible', async () => {
    signIn('sira', ['admin']);
    delete process.env.THAIOML_EDITORIAL_REPOSITORY;
    await expect(listEditorialArticles()).rejects.toThrow('separate private');
    process.env.THAIOML_EDITORIAL_REPOSITORY = 'P-SIRA/THAIOML';
    await expect(saveMarkdownFile(draftPath, draft, 'Save', 'saved-sha')).rejects.toThrow('separate private');
    expect(getRepo).not.toHaveBeenCalled();
    process.env.THAIOML_EDITORIAL_REPOSITORY = 'test-owner/private-drafts';
    getRepo.mockResolvedValueOnce({ data: { private: false, visibility: 'public' } });
    await expect(saveMarkdownFile(draftPath, draft, 'Save', 'saved-sha')).rejects.toThrow('must be private');
    getRef.mockRejectedValueOnce({ status: 404 });
    await expect(getMarkdownFile(draftPath)).rejects.toMatchObject({ status: 404 });
    expect(getContent).not.toHaveBeenCalled();
    expect(createOrUpdateFileContents).not.toHaveBeenCalled();
    expect(createRef).not.toHaveBeenCalled();
  });

  it('lists more than 1,000 drafts in bounded batches from a pinned tree', async () => {
    signIn('sira', ['admin']);
    const count = 1304;
    const sha = (i: number) => i.toString(16).padStart(40, '0');
    getRef.mockResolvedValue({ data: { object: { sha: 'commit' } } });
    getTree.mockImplementation(async ({ tree_sha }) => {
      const directories: Record<string, string> = { commit: 'webapp', webapp: 'content', content: 'docs', docs: 'editorial' };
      const dir = directories[tree_sha];
      return { data: { truncated: false, tree: dir ? [{ path: dir, type: 'tree', sha: dir }]
        : Array.from({ length: count }, (_, i) => ({ path: `article-${i}.md`, type: 'blob', mode: '100644', sha: sha(i + 1) })) } };
    });
    graphql.mockImplementation(async (query: string) => ({ repository: Object.fromEntries(
      Array.from(query.matchAll(/a(\d+):object\(oid:"([a-f0-9]+)"\)/g), ([, alias, oid]) => [`a${alias}`, {
        text: matter.stringify('# Draft\n', { title: `Article ${parseInt(oid, 16)}`, active_author: 'sira', review_status: 'drafting', references: [] }),
        isTruncated: false,
      }]),
    ) }));
    const first = await listEditorialArticles();
    expect(first.articles).toHaveLength(20);
    expect(graphql).toHaveBeenCalledTimes(1);
    const articles = [...first.articles];
    let cursor = first.nextCursor;
    while (cursor) {
      const batch = await listEditorialArticles(cursor);
      expect(batch.articles.length).toBeLessThanOrEqual(20);
      articles.push(...batch.articles);
      cursor = batch.nextCursor;
    }
    expect(articles).toHaveLength(count);
    expect(new Set(articles.map(article => article.path)).size).toBe(count);
    expect(graphql).toHaveBeenCalledTimes(Math.ceil(count / 20));
    expect(getRef).toHaveBeenCalledWith({ owner: 'test-owner', repo: 'private-drafts', ref: 'heads/editorial' });
    expect(getTree.mock.calls.every(([params]) => params.repo === 'private-drafts')).toBe(true);
    expect(graphql.mock.calls.every(([, params]) => params.repo === 'private-drafts')).toBe(true);
    expect(getContent).not.toHaveBeenCalled();
    expect(articles[0].data).not.toHaveProperty('references');
    expect(articles.every(article => isArticleAssignedTo(article, 'sira', {
      isEditor: true, isAuthor: false, isReviewer: false, isStudentReviewer: false,
    }))).toBe(true);
  });

  it('filters unassigned draft metadata on the server', async () => {
    signIn('kk', ['student_reviewer']);
    getRef.mockResolvedValue({ data: { object: { sha: 'commit' } } });
    getTree.mockImplementation(async ({ tree_sha }) => {
      const directories: Record<string, string> = { commit: 'webapp', webapp: 'content', content: 'docs', docs: 'editorial' };
      const dir = directories[tree_sha];
      return { data: { truncated: false, tree: dir ? [{ path: dir, type: 'tree', sha: dir }]
        : ['a', 'b'].map(letter => ({ path: `${letter}.md`, type: 'blob', mode: '100644', sha: letter.repeat(40) })) } };
    });
    graphql.mockResolvedValue({ repository: {
      a0: { text: draft, isTruncated: false },
      a1: { text: matter.stringify('# Private\n', { title: 'Unassigned', active_author: 'other' }), isTruncated: false },
    } });
    expect(await listEditorialArticles()).toMatchObject({ articles: [{ path: 'webapp/content/docs/editorial/a.md', data: { title: 'Bacteria' } }], nextCursor: null });
    await expect(listEditorialArticles({ tree: 'old-tree', offset: 20 })).rejects.toThrow('library has changed');
  });

  it('rejects a proxy review for an unqualified reviewer or against a stale SHA', async () => {
    signIn('sira', ['editor', 'author']);
    getUserList.mockResolvedValue({ data: [{ username: 'prof', publicMetadata: { roles: ['student_reviewer'] } }] });
    await expect(saveMarkdownFile(draftPath, draft, 'Record review', 'old-sha', request)).rejects.toThrow('Reload');
    await expect(saveMarkdownFile(draftPath, draft, 'Record review', 'saved-sha', request)).rejects.toThrow('required review role');
    expect(createOrUpdateFileContents).not.toHaveBeenCalled();
  });

  it('rejects a save if the draft changes during validation', async () => {
    signIn('sira', ['editor', 'author']);
    getContent.mockResolvedValueOnce(stored(draft)).mockResolvedValueOnce(stored(draft, 'other-sha'));
    await expect(saveMarkdownFile(draftPath, draft, 'Save', 'saved-sha')).rejects.toThrow('Reload');
    expect(createOrUpdateFileContents).not.toHaveBeenCalled();
  });

  it('records the qualified reviewer on the server and publishes the saved approval', async () => {
    signIn('sira', ['editor', 'author']);
    getUserList.mockResolvedValue({ data: [{ username: 'prof', publicMetadata: { roles: ['reviewer'] } }] });
    const result = await saveMarkdownFile(draftPath, draft, 'Record review', 'saved-sha', request);
    expect(result.sha).toBe('next-sha');
    expect(matter(result.content).data).toMatchObject({ reviewers: ['prof'], review_status: 'approved' });
    expect(createOrUpdateFileContents).toHaveBeenCalledWith(expect.objectContaining({ owner: 'test-owner', repo: 'private-drafts', sha: 'saved-sha', branch: 'editorial' }));
    expect(getUserList).toHaveBeenCalledWith({ username: ['prof'], limit: 1 });

    getContent.mockImplementation(async ({ path }) => {
      if (path.endsWith('.md')) return stored(result.content, 'next-sha');
      throw { status: 404 };
    });
    list.mockResolvedValue({ data: [] });
    create.mockResolvedValue({ data: { number: 12 } });
    const published = await moveMarkdownFile(draftPath, articlePath, proposedStatus(result.content, 'published'), 'Publish', 'next-sha');
    expect(matter(published.content).data).toMatchObject({ review_status: 'published', reviewers: ['prof'] });
    expect(createTree).toHaveBeenCalledWith(expect.objectContaining({ repo: 'thaioml', tree: [expect.objectContaining({ path: articlePath, sha: expect.any(String) })] }));
    expect(create).toHaveBeenCalledWith(expect.objectContaining({ owner: 'p-sira', repo: 'thaioml', head: 'publish/bacteria', base: 'main' }));
    expect(createTree).toHaveBeenCalledWith(expect.objectContaining({ repo: 'private-drafts', tree: [{ path: draftPath, mode: '100644', type: 'blob', sha: null }] }));
    expect(updateRef).toHaveBeenLastCalledWith(expect.objectContaining({ repo: 'private-drafts', ref: 'heads/editorial', force: false }));
    expect(create.mock.invocationCallOrder[0]).toBeLessThan(updateRef.mock.invocationCallOrder[1]);
  });

  it('retains the approved draft if PR creation fails', async () => {
    signIn('prof', ['reviewer']);
    const approved = await saveMarkdownFile(draftPath, draft, 'Record review', 'saved-sha', request);
    signIn('sira', ['editor', 'author']);
    getContent.mockImplementation(async ({ path }) => {
      if (path.endsWith('.md')) return stored(approved.content, 'next-sha');
      throw { status: 404 };
    });
    list.mockResolvedValue({ data: [] });
    create.mockRejectedValue(new Error('GitHub unavailable'));
    await expect(moveMarkdownFile(draftPath, articlePath, proposedStatus(approved.content, 'published'), 'Publish', 'next-sha')).rejects.toThrow('GitHub unavailable');
    expect(updateRef.mock.calls.some(([params]) => params.repo === 'private-drafts')).toBe(false);
  });

  it('rejects publishing without a saved qualified review before writing to a branch', async () => {
    signIn('sira', ['editor', 'author']);
    await expect(moveMarkdownFile(draftPath, articlePath, proposedStatus(draft, 'published'), 'Publish', 'saved-sha')).rejects.toThrow('approved revision');
    expect(createRef).not.toHaveBeenCalled();
    expect(createOrUpdateFileContents).not.toHaveBeenCalled();
    expect(updateRef.mock.calls.some(([params]) => params.repo === 'private-drafts')).toBe(false);
  });

  it('loads a published article into a new editorial revision without permitting a review before staging', async () => {
    signIn('sira', ['editor', 'author']);
    getContent.mockImplementation(async ({ repo, ref, path }) => {
      if (repo === 'thaioml' && ref === 'main' && path === articlePath) return stored(proposedStatus(draft, 'published'), 'main-sha');
      throw { status: 404 };
    });
    const source = await getMarkdownFile(draftPath);
    expect(source).toMatchObject({ sha: 'main-sha', isStaged: false, forbidden: false });
    expect(matter(source.content!).data.review_status).toBe('drafting');
    await expect(saveMarkdownFile(draftPath, source.content!, 'Review', 'main-sha', request)).rejects.toThrow('Save the editorial draft');
    await saveMarkdownFile(draftPath, source.content!, 'Stage', 'main-sha');
    expect(createOrUpdateFileContents).toHaveBeenCalledWith(expect.objectContaining({ repo: 'private-drafts', path: draftPath, branch: 'editorial', sha: undefined }));
  });

  it('authorizes private uploads and prevents client-forged media ownership', async () => {
    const form = new FormData();
    form.set('rightsConfirmed', 'true');
    form.set('file', new File([imageBytes], 'figure.png', { type: 'image/png' }));
    signIn('prof', ['reviewer']);
    await expect(uploadArticleMedia(draftPath, 'saved-sha', form)).rejects.toThrow('active author or an editor');
    expect(createBlob).not.toHaveBeenCalled();
    signIn('sira', ['author']);
    await expect(uploadArticleMedia(draftPath, 'stale-sha', form)).rejects.toThrow('Reload');
    const parsed = matter(draft);
    const forged = matter.stringify(imageBody, { ...parsed.data, media_inventory: { [imageId]: 'available' } });
    await expect(saveMarkdownFile(draftPath, forged, 'Save', 'saved-sha')).rejects.toThrow('missing');
    const result = await uploadArticleMedia(draftPath, 'saved-sha', form);
    expect(result.src).toBe(mediaPath('bacteria', imageId));
    expect(matter(result.content).data.media_inventory).toEqual({ [imageId]: 'available' });
    expect(matter(result.content).content).toBe(parsed.content);
    expect(createTree).toHaveBeenCalledWith(expect.objectContaining({ repo: 'private-drafts', base_tree: 'parent-tree', tree: [
      { path: draftPath, mode: '100644', type: 'blob', sha: result.sha },
      { path: imageFile, mode: '100644', type: 'blob', sha: gitBlobSha(imageBytes) },
    ] }));
    expect(updateRef).toHaveBeenCalledWith(expect.objectContaining({ repo: 'private-drafts', ref: 'heads/editorial', force: false }));
    getContent.mockImplementation(async ({ path }) => path === imageFile ? imageRecord : stored(result.content, result.sha));
    expect(await readArticleMedia('bacteria', imageId)).toMatchObject({ bytes: imageBytes, type: 'image/png' });
    signIn('other', ['author']);
    expect(await readArticleMedia('bacteria', imageId)).toBeNull();
  });

  it('removes an unused image and inventory entry together, without deleting public history', async () => {
    signIn('sira', ['author']);
    const data = { ...matter(draft).data, media_inventory: { [imageId]: 'available' } };
    getContent.mockResolvedValue(stored(matter.stringify(imageBody, data)));
    await expect(removeArticleMedia(draftPath, 'saved-sha', imageId)).rejects.toThrow('Remove the image');
    expect(updateRef).not.toHaveBeenCalled();
    getContent.mockImplementation(async ({ path }) => path === imageFile ? imageRecord : stored(matter.stringify('Teaching content.\n', data)));
    const removed = await removeArticleMedia(draftPath, 'saved-sha', imageId);
    expect(matter(removed.content).data.media_inventory).toBeUndefined();
    expect(createTree).toHaveBeenCalledWith(expect.objectContaining({ repo: 'private-drafts', tree: [
      { path: draftPath, mode: '100644', type: 'blob', sha: removed.sha },
      { path: imageFile, mode: '100644', type: 'blob', sha: null },
    ] }));
    expect(updateRef.mock.calls.every(([params]) => params.repo === 'private-drafts' && !params.force)).toBe(true);
  });

  it('copies only approved images with the public article, prunes old copies and cleans private files after the PR', async () => {
    const content = matter.stringify(imageBody, { ...matter(draft).data, media_inventory: { [imageId]: 'available' } });
    getContent.mockResolvedValue(stored(content));
    signIn('prof', ['reviewer']);
    const approved = await saveMarkdownFile(draftPath, content, 'Review', 'saved-sha', request);
    getContent.mockImplementation(async ({ path, repo }) => {
      if (path === draftPath) return stored(approved.content, 'next-sha');
      if (repo === 'private-drafts' && path === imageFile) return imageRecord;
      if (path === 'webapp/media/editorial/bacteria') return { data: [{ name: imageId, type: 'file' }] };
      if (path === 'webapp/public/media/bacteria') return { data: [{ name: obsoleteId, type: 'file' }] };
      throw { status: 404 };
    });
    signIn('sira', ['editor']);
    list.mockResolvedValue({ data: [] });
    create.mockResolvedValue({ data: { number: 12 } });
    const published = await moveMarkdownFile(draftPath, articlePath, proposedStatus(approved.content, 'published'), 'Publish', 'next-sha');
    expect(matter(published.content).data.media_inventory).toEqual({ [imageId]: 'retained' });
    expect(createTree).toHaveBeenCalledWith(expect.objectContaining({ repo: 'thaioml', tree: [
      { path: articlePath, mode: '100644', type: 'blob', sha: gitBlobSha(Buffer.from(published.content)) },
      { path: publicImage, mode: '100644', type: 'blob', sha: gitBlobSha(imageBytes) },
      { path: publicMediaFile('bacteria', obsoleteId), mode: '100644', type: 'blob', sha: null },
    ] }));
    expect(createTree).toHaveBeenLastCalledWith(expect.objectContaining({ repo: 'private-drafts', tree: [
      { path: draftPath, mode: '100644', type: 'blob', sha: null },
      { path: imageFile, mode: '100644', type: 'blob', sha: null },
    ] }));
    expect(create.mock.invocationCallOrder[0]).toBeLessThan(updateRef.mock.invocationCallOrder[1]);
  });

  it('does not retry or force a concurrent media commit', async () => {
    signIn('sira', ['author']);
    const form = new FormData();
    form.set('rightsConfirmed', 'true');
    form.set('file', new File([imageBytes], 'figure.png', { type: 'image/png' }));
    updateRef.mockRejectedValueOnce({ status: 422 });
    await expect(uploadArticleMedia(draftPath, 'saved-sha', form)).rejects.toMatchObject({ status: 422 });
    expect(updateRef).toHaveBeenCalledTimes(1);
    expect(updateRef).toHaveBeenCalledWith(expect.objectContaining({ force: false }));
    expect(createOrUpdateFileContents).not.toHaveBeenCalled();
  });
});
