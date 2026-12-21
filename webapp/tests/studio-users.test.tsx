import { chooseSelectOption } from './select-field-helpers';
import '@testing-library/jest-dom';
import { render, screen, fireEvent } from '@testing-library/react';
import { clerkClient, currentUser, type User } from '@clerk/nextjs/server';
import StudioUsersPage from '@/app/studio/users/page';
import { assignEditorialRoles, assignEditorialSections } from '@/app/actions/editorial-roles';

jest.mock('server-only', () => ({}), { virtual: true });
jest.mock('@clerk/nextjs/server', () => ({ currentUser: jest.fn(), clerkClient: jest.fn() }));
jest.mock('next/navigation', () => ({ redirect: jest.fn((path: string) => { throw new Error(path); }) }));
jest.mock('@/app/actions/editorial-roles', () => ({ assignEditorialRoles: jest.fn(), assignEditorialSections: jest.fn() }));
jest.mock('@/app/actions/profile', () => ({ saveProfileCredentials: jest.fn() }));

const account = (id: string, roles: string[], username: string | null = 'alex') => ({
  id, username, firstName: 'Alex', lastName: 'Example', publicMetadata: { roles }, privateMetadata: {},
}) as unknown as User;
const getUserList = jest.fn();
const search = () => StudioUsersPage({ searchParams: Promise.resolve({ q: 'alex' }) });

beforeEach(() => {
  jest.resetAllMocks();
  // Keep redirect's throwing behavior after resetting mocks.
  jest.requireMock('next/navigation').redirect.mockImplementation((path: string) => { throw new Error(path); });
  jest.mocked(clerkClient).mockResolvedValue({ users: { getUserList } } as unknown as Awaited<ReturnType<typeof clerkClient>>);
});

it('protects the page before querying Clerk for accounts', async () => {
  jest.mocked(currentUser).mockResolvedValue(null);
  await expect(search()).rejects.toThrow('/sign-in?redirect_url=%2Fstudio%2Fusers');
  jest.mocked(currentUser).mockResolvedValue(account('user_actor', ['section_editor', 'reviewer']));
  await expect(search()).rejects.toThrow('/studio');
  expect(clerkClient).not.toHaveBeenCalled();
});

it('lets a division editor assign reviewer roles to themselves and displays readable role names', async () => {
  const actor = account('user_actor', ['division_editor', 'author']);
  jest.mocked(currentUser).mockResolvedValue(actor);
  getUserList.mockResolvedValue({ data: [actor], totalCount: 1 });
  jest.mocked(assignEditorialRoles).mockResolvedValue({ error: null, roles: ['division_editor', 'author', 'student_reviewer', 'reviewer'] });

  render(await search());
  expect(screen.queryByText('Medical verification')).not.toBeInTheDocument();
  expect(getUserList).toHaveBeenCalledWith({ query: 'alex', limit: 20 });
  fireEvent.click(screen.getByRole('checkbox', { name: 'Student reviewer' }));
  fireEvent.click(screen.getByRole('checkbox', { name: 'Medical reviewer' }));
  fireEvent.click(screen.getByRole('button', { name: 'Assign Roles' }));

  expect(await screen.findByText('Current roles: Division editor, Author, Student reviewer, Medical reviewer')).toBeVisible();
  expect(assignEditorialRoles).toHaveBeenCalledWith(actor.id, ['student_reviewer', 'reviewer']);
  expect(screen.getByRole('checkbox', { name: 'Medical reviewer (assigned)' })).toBeDisabled();
});

it('lets a division editor manage sections and medical verification for another user', async () => {
  jest.mocked(currentUser).mockResolvedValue(account('user_actor', ['division_editor']));
  const target = account('user_target', ['section_editor']);
  target.publicMetadata.editorialSections = ['Bacteria'];
  target.privateMetadata.thaiomlCredentials = { verifiedMD: true, specialties: [] };
  getUserList.mockResolvedValue({ data: [target], totalCount: 1 });
  jest.mocked(assignEditorialSections).mockResolvedValue({ error: null, sections: ['Bacteria', 'Medicine / Cardiology'] });

  render(await search());
  fireEvent.click(screen.getByText('Medical verification'));
  expect(screen.getByRole('radio', { name: 'Verified MD' })).toBeChecked();
  expect(screen.getByRole('checkbox', { name: 'Medical reviewer' })).toBeEnabled();
  expect(screen.queryByRole('checkbox', { name: 'Student reviewer' })).not.toBeInTheDocument();
  expect(screen.queryByRole('checkbox', { name: 'Author' })).not.toBeInTheDocument();
  chooseSelectOption(screen.getByLabelText('Editorial division'), 'Medicine');
  chooseSelectOption(screen.getByLabelText('Medicine section'), 'Cardiology');
  fireEvent.click(screen.getByRole('button', { name: 'Assign Sections' }));
  expect(await screen.findByText('Sections assigned.')).toBeVisible();
  expect(screen.getByText('Current editorial sections: Bacteria, Medicine / Cardiology')).toBeVisible();
  expect(assignEditorialSections).toHaveBeenCalledWith('user_target', ['Medicine / Cardiology']);
});
