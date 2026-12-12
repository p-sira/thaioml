/** @jest-environment node */
import { clerkClient, currentUser } from '@clerk/nextjs/server';
import { Octokit } from 'octokit';
import matter from 'gray-matter';
import { getMarkdownFile, listEditorialArticles, moveMarkdownFile, saveMarkdownFile } from '@/app/actions/github';
import { isArticleAssignedTo } from '@/lib/editorial';

jest.mock('@clerk/nextjs/server', () => ({ currentUser: jest.fn(), clerkClient: jest.fn() }));
jest.mock('octokit', () => ({ Octokit: jest.fn() }));

const draftPath = 'webapp/content/docs/editorial/bacteria.md';
const articlePath = 'webapp/content/docs/articles/bacteria.md';
const draft = matter.stringify('# Bacteria\n\nTeaching content.\n', {
  title: 'Bacteria', active_author: 'sira', authors: ['sira'], assigned_student_reviewers: ['kk'],
  assigned_reviewers: ['prof'], review_status: 'in_review',
});
const getContent = jest.fn();
const getBranch = jest.fn();
const getRepo = jest.fn();
const createOrUpdateFileContents = jest.fn();
const deleteFile = jest.fn();
const getRef = jest.fn();
const getTree = jest.fn();
const graphql = jest.fn();
const createRef = jest.fn();
const list = jest.fn();
const create = jest.fn();
const requestReviewers = jest.fn();
const getUserList = jest.fn();
const mockClient = { graphql, rest: { repos: { get: getRepo, getContent, getBranch, createOrUpdateFileContents, deleteFile },
  git: { getRef, getTree, createRef }, pulls: { list, create, requestReviewers } } };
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
    getContent.mockResolvedValue(stored(draft));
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
    expect(getBranch).not.toHaveBeenCalled();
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
    const articles = await listEditorialArticles();
    expect(articles).toHaveLength(count);
    expect(graphql).toHaveBeenCalledTimes(Math.ceil(count / 50));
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
    expect(await listEditorialArticles()).toMatchObject([{ path: 'webapp/content/docs/editorial/a.md', data: { title: 'Bacteria' } }]);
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

    getContent.mockResolvedValue(stored(result.content, 'next-sha'));
    list.mockResolvedValue({ data: [] });
    create.mockResolvedValue({ data: { number: 12 } });
    const published = await moveMarkdownFile(draftPath, articlePath, proposedStatus(result.content, 'published'), 'Publish', 'next-sha');
    expect(matter(published.content).data).toMatchObject({ review_status: 'published', reviewers: ['prof'] });
    expect(createOrUpdateFileContents).toHaveBeenLastCalledWith(expect.objectContaining({ owner: 'p-sira', repo: 'thaioml', path: articlePath, branch: 'publish/bacteria' }));
    expect(create).toHaveBeenCalledWith(expect.objectContaining({ owner: 'p-sira', repo: 'thaioml', head: 'publish/bacteria', base: 'main' }));
    expect(deleteFile).toHaveBeenCalledWith(expect.objectContaining({ owner: 'test-owner', repo: 'private-drafts', path: draftPath, sha: 'next-sha', branch: 'editorial' }));
    expect(create.mock.invocationCallOrder[0]).toBeLessThan(deleteFile.mock.invocationCallOrder[0]);
  });

  it('retains the approved draft if PR creation fails', async () => {
    signIn('prof', ['reviewer']);
    const approved = await saveMarkdownFile(draftPath, draft, 'Record review', 'saved-sha', request);
    signIn('sira', ['editor', 'author']);
    getContent.mockResolvedValue(stored(approved.content, 'next-sha'));
    list.mockResolvedValue({ data: [] });
    create.mockRejectedValue(new Error('GitHub unavailable'));
    await expect(moveMarkdownFile(draftPath, articlePath, proposedStatus(approved.content, 'published'), 'Publish', 'next-sha')).rejects.toThrow('GitHub unavailable');
    expect(deleteFile).not.toHaveBeenCalled();
  });

  it('rejects publishing without a saved qualified review before writing to a branch', async () => {
    signIn('sira', ['editor', 'author']);
    await expect(moveMarkdownFile(draftPath, articlePath, proposedStatus(draft, 'published'), 'Publish', 'saved-sha')).rejects.toThrow('approved revision');
    expect(getBranch).not.toHaveBeenCalled();
    expect(createOrUpdateFileContents).not.toHaveBeenCalled();
    expect(deleteFile).not.toHaveBeenCalled();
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
});
