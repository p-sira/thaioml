/** @jest-environment node */
import { currentUser } from '@clerk/nextjs/server';
import { commitFiles } from '@/lib/github-media';
import { getEditorialStore, getOctokit, readFile } from '@/lib/studio-git-store';
import { loadStudioRedirects, saveStudioRedirects } from '@/lib/studio-redirects';

jest.mock('@clerk/nextjs/server', () => ({ currentUser: jest.fn() }));
jest.mock('@/lib/github-media', () => ({ ...jest.requireActual('@/lib/github-media'), commitFiles: jest.fn() }));
jest.mock('@/lib/studio-git-store', () => ({ getEditorialStore: jest.fn(), getOctokit: jest.fn(), readFile: jest.fn() }));
jest.mock('@/lib/github-config', () => ({
  ...jest.requireActual('@/lib/github-config'),
  getEditorialRepository: () => ({ owner: 'owner', repo: 'editorial' }),
}));

const head = 'a'.repeat(40);
const revision = 'b'.repeat(40);
const repo = { owner: 'owner', repo: 'editorial' };
const rules = { articles: [], concepts: [{
  from: '9040008',
  to: '71854001#ascending-colon',
  fromTerm: 'Ascending colon structure (body structure)',
  toTerm: 'Colon structure (body structure)',
}] };
const mockUser = jest.mocked(currentUser);
const mockFile = jest.mocked(readFile);
const mockCommit = jest.mocked(commitFiles);
function signInAs(role: string) {
  mockUser.mockResolvedValue({ id: 'user_1', publicMetadata: { roles: [role] }, emailAddresses: [] } as never);
}

beforeEach(() => {
  jest.clearAllMocks();
  jest.mocked(getOctokit).mockReturnValue({
    rest: { git: { getCommit: jest.fn().mockResolvedValue({ data: { tree: { sha: head } } }) } },
  } as never);
  jest.mocked(getEditorialStore).mockResolvedValue({ repository: repo, sha: head });
  mockFile.mockResolvedValue(null);
  mockCommit.mockResolvedValue(head);
});

it('requires sign-in and rejects scoped editors before opening the repository', async () => {
  mockUser.mockResolvedValue(null);
  await expect(loadStudioRedirects()).rejects.toMatchObject({ httpStatus: 401 });
  await expect(saveStudioRedirects(rules, null)).rejects.toMatchObject({ httpStatus: 401 });
  signInAs('division_editor');
  await expect(loadStudioRedirects()).rejects.toMatchObject({ httpStatus: 403 });
  await expect(saveStudioRedirects(rules, null)).rejects.toMatchObject({ httpStatus: 403 });
  expect(getOctokit).not.toHaveBeenCalled();
});

it('loads the existing redirects and writes an editor-in-chief change to Git', async () => {
  signInAs('editor_in_chief');
  const saved = await loadStudioRedirects();
  expect(saved.redirects.concepts).toContainEqual({
    from: '244261004',
    to: '7832008',
    fromTerm: 'Structure of abdominal visceral artery (body structure)',
    toTerm: 'Abdominal aorta structure (body structure)',
  });
  expect(saved.revision).toBeNull();
  await expect(saveStudioRedirects(rules, saved.revision)).resolves.toMatchObject({ redirects: rules });
  expect(mockCommit).toHaveBeenCalledWith(expect.anything(), repo, 'editorial', { head, baseTree: head },
    [{ path: 'redirects.json', content: JSON.stringify(rules, null, 2) + '\n' }], expect.any(String), expect.anything(), expect.any(Function));
});

it('rejects a concurrent change and preserves the latest revision on an identical retry', async () => {
  signInAs('admin');
  mockFile.mockResolvedValue({ sha: revision, content: JSON.stringify(rules, null, 2) + '\n' });
  await expect(saveStudioRedirects({ articles: [], concepts: [] }, null)).rejects.toMatchObject({ httpStatus: 409 });
  await expect(saveStudioRedirects(rules, null)).resolves.toEqual({ redirects: rules, revision });
  expect(mockCommit).not.toHaveBeenCalled();
});

it('preserves untouched legacy aliases while requiring terms on changed aliases', async () => {
  signInAs('editor_in_chief');
  const legacy = { articles: [], concepts: [{ from: '9040008', to: '71854001' }] };
  mockFile.mockResolvedValue({ sha: revision, content: JSON.stringify(legacy) });
  await expect(saveStudioRedirects({
    ...legacy, concepts: [{ from: '9040008', to: '71854001#ascending-colon' }],
  }, revision)).rejects.toThrow('Save a source and destination term');
  expect(mockCommit).not.toHaveBeenCalled();

  const updated = { ...legacy, articles: [{ from: 'old', to: 'new' }] };
  await expect(saveStudioRedirects(updated, revision)).resolves.toMatchObject({ redirects: updated });
  await expect(saveStudioRedirects(rules, revision)).resolves.toMatchObject({ redirects: rules });
});
