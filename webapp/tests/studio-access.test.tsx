/** @jest-environment node */
import { currentUser, type User } from '@clerk/nextjs/server';
import { redirect } from 'next/navigation';
import { getEditorialPermissions, requireEditorialUser, requireUser } from '@/lib/auth';

jest.mock('server-only', () => ({}), { virtual: true });
jest.mock('@clerk/nextjs/server', () => ({ currentUser: jest.fn() }));
jest.mock('next/navigation', () => ({ redirect: jest.fn((path: string) => { throw new Error(path); }) }));

const user = (roles: string[]) => ({ id: 'user_test', publicMetadata: { roles } }) as unknown as User;

describe('Studio access', () => {
  beforeEach(() => {
    jest.clearAllMocks();
  });

  it('returns anonymous visitors to the Studio after sign-in', async () => {
    jest.mocked(currentUser).mockResolvedValue(null);
    await expect(requireUser('/studio')).rejects.toThrow('/sign-in?redirect_url=%2Fstudio');
  });

  it('shows the restricted landing page to users without editorial roles', async () => {
    const reader = user([]);
    jest.mocked(currentUser).mockResolvedValue(reader);
    expect(getEditorialPermissions(reader)).toBeNull();
    await expect(requireEditorialUser()).rejects.toThrow('/studio');
    expect(redirect).toHaveBeenCalledWith('/studio');
  });

  it('preserves the editorial role flags for authorized users', async () => {
    const editor = user(['editor', 'student_reviewer']);
    jest.mocked(currentUser).mockResolvedValue(editor);
    await expect(requireEditorialUser()).resolves.toMatchObject({ user: editor, isEditor: true, isAdmin: false, isStudentReviewer: true });
    expect(redirect).not.toHaveBeenCalled();
  });
});
