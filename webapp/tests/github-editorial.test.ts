/** @jest-environment node */
import { clerkClient, currentUser } from '@clerk/nextjs/server';
import { Octokit } from 'octokit';
import matter from 'gray-matter';
import { getMarkdownFile, moveMarkdownFile, saveMarkdownFile } from '@/app/actions/github';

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
const merge = jest.fn();
const createOrUpdateFileContents = jest.fn();
const deleteFile = jest.fn();
const getRef = jest.fn();
const createRef = jest.fn();
const list = jest.fn();
const create = jest.fn();
const requestReviewers = jest.fn();
const getUserList = jest.fn();
const mockClient = { rest: { repos: { getContent, getBranch, merge, createOrUpdateFileContents, deleteFile },
  git: { getRef, createRef }, pulls: { list, create, requestReviewers } } };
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
  beforeEach(() => {
    jest.resetAllMocks();
    process.env.THAIOML_BOT_GITHUB_TOKEN = 'test-token';
    jest.mocked(Octokit).mockImplementation(() => mockClient as unknown as Octokit);
    jest.mocked(clerkClient).mockResolvedValue({ users: { getUserList } } as unknown as Awaited<ReturnType<typeof clerkClient>>);
    getContent.mockResolvedValue(stored(draft));
    createOrUpdateFileContents.mockResolvedValue({ data: { content: { sha: 'next-sha' } } });
  });
  afterAll(() => {
    if (originalToken === undefined) delete process.env.THAIOML_BOT_GITHUB_TOKEN;
    else process.env.THAIOML_BOT_GITHUB_TOKEN = originalToken;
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

  it('rejects a proxy review for an unqualified reviewer or against a stale SHA', async () => {
    signIn('sira', ['editor', 'author']);
    getUserList.mockResolvedValue({ data: [{ username: 'prof', publicMetadata: { roles: ['student_reviewer'] } }] });
    await expect(saveMarkdownFile(draftPath, draft, 'Record review', 'old-sha', request)).rejects.toThrow('Reload');
    await expect(saveMarkdownFile(draftPath, draft, 'Record review', 'saved-sha', request)).rejects.toThrow('required review role');
    expect(createOrUpdateFileContents).not.toHaveBeenCalled();
  });

  it('rejects a save if the draft changes while the editorial branch is synchronized', async () => {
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
    expect(createOrUpdateFileContents).toHaveBeenCalledWith(expect.objectContaining({ sha: 'saved-sha', branch: 'editorial' }));
    expect(getUserList).toHaveBeenCalledWith({ username: ['prof'], limit: 1 });

    getContent.mockResolvedValue(stored(result.content, 'next-sha'));
    list.mockResolvedValue({ data: [] });
    create.mockResolvedValue({ data: { number: 12 } });
    const published = await moveMarkdownFile(draftPath, articlePath, proposedStatus(result.content, 'published'), 'Publish', 'next-sha');
    expect(matter(published.content).data).toMatchObject({ review_status: 'published', reviewers: ['prof'] });
    expect(createOrUpdateFileContents).toHaveBeenLastCalledWith(expect.objectContaining({ path: articlePath, branch: 'publish/bacteria' }));
    expect(deleteFile).toHaveBeenCalledWith(expect.objectContaining({ path: draftPath, sha: 'next-sha', branch: 'editorial' }));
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
    getContent.mockImplementation(async ({ ref, path }) => {
      if (ref === 'main' && path === articlePath) return stored(proposedStatus(draft, 'published'), 'main-sha');
      throw { status: 404 };
    });
    const source = await getMarkdownFile(draftPath);
    expect(source).toMatchObject({ sha: 'main-sha', isStaged: false, forbidden: false });
    expect(matter(source.content!).data.review_status).toBe('drafting');
    await expect(saveMarkdownFile(draftPath, source.content!, 'Review', 'main-sha', request)).rejects.toThrow('Save the editorial draft');
    await saveMarkdownFile(draftPath, source.content!, 'Stage', 'main-sha');
    expect(createOrUpdateFileContents).toHaveBeenCalledWith(expect.objectContaining({ path: draftPath, branch: 'editorial', sha: undefined }));
  });
});
