/** @jest-environment node */
import { clerkClient, currentUser, type User } from '@clerk/nextjs/server';
import { assignEditorialRoles, assignEditorialSections } from '@/app/actions/editorial-roles';

jest.mock('server-only', () => ({}), { virtual: true });
jest.mock('@clerk/nextjs/server', () => ({ currentUser: jest.fn(), clerkClient: jest.fn() }));

const account = (id: string, roles: string[], username: string | null = 'contributor') => ({
  id, username, publicMetadata: { roles, theme: 'leuko' },
}) as unknown as User;
const getUser = jest.fn();
const updateUserMetadata = jest.fn();

beforeEach(() => {
  jest.resetAllMocks();
  jest.mocked(clerkClient).mockResolvedValue({ users: { getUser, updateUserMetadata } } as unknown as Awaited<ReturnType<typeof clerkClient>>);
  getUser.mockResolvedValue(account('user_target', ['researcher', 'author']));
  updateUserMetadata.mockImplementation(async (id, { publicMetadata }) => account(id, publicMetadata.roles));
});

it.each([null, [], ['author'], ['student_reviewer'], ['reviewer'], ['section_editor'], ['editor', 'section_editor']].map(roles => ({ roles })))('denies callers without a management role ($roles)', async ({ roles }) => {
  jest.mocked(currentUser).mockResolvedValue(roles === null ? null : account('user_actor', roles));
  expect((await assignEditorialRoles('user_target', ['reviewer'])).error).toBeTruthy();
  expect((await assignEditorialRoles('user_actor', ['student_reviewer', 'reviewer'])).error).toBeTruthy();
  expect((await assignEditorialSections('user_target', ['Medicine / Cardiology'])).error).toBeTruthy();
  expect(clerkClient).not.toHaveBeenCalled();
});

it.each(['editor', 'editor_in_chief', 'admin'])('allows %s to grant roles while preserving existing metadata and roles', async role => {
  jest.mocked(currentUser).mockResolvedValue(account('user_actor', [role]));
  const result = await assignEditorialRoles('user_target', ['student_reviewer', 'reviewer']);
  expect(result).toEqual({ error: null, roles: ['researcher', 'author', 'student_reviewer', 'reviewer'] });
  expect(getUser).toHaveBeenCalledWith('user_target');
  expect(updateUserMetadata).toHaveBeenCalledWith('user_target', { publicMetadata: { roles: result.roles } });
});

it('allows division editors to grant medical reviewer status', async () => {
  jest.mocked(currentUser).mockResolvedValue(account('user_actor', ['division_editor']));
  expect((await assignEditorialRoles('user_target', ['reviewer', 'student_reviewer'])).error).toBeTruthy();
  expect(updateUserMetadata).not.toHaveBeenCalled();
  expect(await assignEditorialRoles('user_target', ['reviewer'])).toEqual({ error: null, roles: ['researcher', 'author', 'reviewer'] });
});

it.each(['division_editor', 'editor_in_chief', 'admin', 'editor'])('allows %s to append section labels without changing roles', async role => {
  jest.mocked(currentUser).mockResolvedValue(account('user_actor', [role]));
  const target = account('user_target', ['section_editor', 'author']);
  target.publicMetadata.editorialSections = ['Bacteria'];
  getUser.mockResolvedValue(target);
  updateUserMetadata.mockImplementation(async (_id, { publicMetadata }) => ({
    ...target, publicMetadata: { ...target.publicMetadata, ...publicMetadata },
  }));

  expect(await assignEditorialSections('user_target', ['Medicine / Cardiology', 'Orthopedics / Spine'])).toEqual({
    error: null, sections: ['Bacteria', 'Medicine / Cardiology', 'Orthopedics / Spine'],
  });
  expect(updateUserMetadata).toHaveBeenCalledWith('user_target', {
    publicMetadata: { editorialSections: ['Bacteria', 'Medicine / Cardiology', 'Orthopedics / Spine'] },
  });
});

it('rejects self-assignment, invalid labels and targets without a section editor role', async () => {
  jest.mocked(currentUser).mockResolvedValue(account('user_actor', ['division_editor', 'section_editor']));
  expect((await assignEditorialSections('user_actor', ['Medicine / Cardiology'])).error).toBeTruthy();
  expect((await assignEditorialSections('user_target', ['Medicine / Urology'])).error).toBeTruthy();
  expect((await assignEditorialSections('user_target', ['Bacteria'])).error).toBeTruthy();
  expect(clerkClient).not.toHaveBeenCalled();
  expect((await assignEditorialSections('user_target', ['Medicine / Cardiology'])).error).toBeTruthy();
  const target = account('user_target', ['section_editor']);
  target.publicMetadata.editorialSections = ['Medicine / Cardiology'];
  getUser.mockResolvedValue(target);
  expect(await assignEditorialSections('user_target', ['Medicine / Cardiology'])).toEqual({ error: null, sections: ['Medicine / Cardiology'] });
  expect(updateUserMetadata).not.toHaveBeenCalled();
});

it.each([[], ['admin'], ['editor'], ['reviewer', 'admin'], 'author'].map(roles => ({ roles })))('rejects invalid grant inputs ($roles)', async ({ roles }) => {
  jest.mocked(currentUser).mockResolvedValue(account('user_actor', ['editor']));
  expect((await assignEditorialRoles('user_target', roles)).error).toBeTruthy();
  expect(clerkClient).not.toHaveBeenCalled();
});

it('allows division editors to grant both reviewer roles to their own account', async () => {
  const actor = account('user_actor', ['division_editor']);
  jest.mocked(currentUser).mockResolvedValue(actor);
  getUser.mockResolvedValue(actor);
  const roles = ['division_editor', 'student_reviewer', 'reviewer'];
  expect(await assignEditorialRoles(actor.id, ['student_reviewer', 'reviewer'])).toEqual({ error: null, roles });
  expect(updateUserMetadata).toHaveBeenCalledWith(actor.id, { publicMetadata: { roles } });
});

it('does not write metadata for a repeated grant or an account without a username', async () => {
  jest.mocked(currentUser).mockResolvedValue(account('user_actor', ['admin']));
  expect(await assignEditorialRoles('user_target', ['author'])).toEqual({ error: null, roles: ['researcher', 'author'] });
  getUser.mockResolvedValue(account('user_target', [], null));
  expect((await assignEditorialRoles('user_target', ['reviewer'])).error).toBeTruthy();
  expect(updateUserMetadata).not.toHaveBeenCalled();
});

it('rejects invalid user IDs and handles Clerk failures', async () => {
  jest.mocked(currentUser).mockResolvedValue(account('user_actor', ['editor']));
  expect((await assignEditorialRoles('invalid', ['author'])).error).toBeTruthy();
  expect(clerkClient).not.toHaveBeenCalled();
  getUser.mockRejectedValue(new Error('Clerk unavailable'));
  expect((await assignEditorialRoles('user_target', ['reviewer'])).error).toBeTruthy();
  expect(updateUserMetadata).not.toHaveBeenCalled();
});
