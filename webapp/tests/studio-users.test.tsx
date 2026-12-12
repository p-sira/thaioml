import '@testing-library/jest-dom';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import { clerkClient, currentUser, type User } from '@clerk/nextjs/server';
import StudioUsersPage from '@/app/studio/users/page';
import { assignEditorialRoles, assignEditorialSections } from '@/app/actions/editorial-roles';

jest.mock('server-only', () => ({}), { virtual: true });
jest.mock('@clerk/nextjs/server', () => ({ currentUser: jest.fn(), clerkClient: jest.fn() }));
jest.mock('next/navigation', () => ({ redirect: jest.fn((path: string) => { throw new Error(path); }) }));
jest.mock('@/app/actions/editorial-roles', () => ({ assignEditorialRoles: jest.fn(), assignEditorialSections: jest.fn() }));

const account = (id: string, roles: string[], username: string | null = 'alex') => ({
  id, username, firstName: 'Alex', lastName: 'Example', publicMetadata: { roles },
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

it('shows current roles and grants selected roles for a matching account', async () => {
  jest.mocked(currentUser).mockResolvedValue(account('user_actor', ['editor']));
  getUserList.mockResolvedValue({ data: [account('user_target', ['author'])], totalCount: 1 });
  jest.mocked(assignEditorialRoles).mockResolvedValue({ error: null, roles: ['author', 'reviewer'] });
  render(await search());
  expect(getUserList).toHaveBeenCalledWith({ query: 'alex', limit: 20 });
  expect(screen.getByRole('checkbox', { name: 'Author (assigned)' })).toBeChecked();
  expect(screen.getByRole('checkbox', { name: 'Author (assigned)' })).toBeDisabled();
  fireEvent.click(screen.getByRole('checkbox', { name: 'Medical reviewer' }));
  fireEvent.click(screen.getByRole('button', { name: 'Assign Roles' }));
  await waitFor(() => expect(screen.getByText('Roles assigned.')).toBeVisible());
  expect(assignEditorialRoles).toHaveBeenCalledWith('user_target', ['reviewer']);
  expect(screen.getByRole('checkbox', { name: 'Medical reviewer (assigned)' })).toBeDisabled();
});

it('lets a division editor add sections to a section editor from Studio', async () => {
  jest.mocked(currentUser).mockResolvedValue(account('user_actor', ['division_editor']));
  const target = account('user_target', ['section_editor']);
  target.publicMetadata.editorialSections = ['Bacteria'];
  getUserList.mockResolvedValue({ data: [target], totalCount: 1 });
  jest.mocked(assignEditorialSections).mockResolvedValue({ error: null, sections: ['Bacteria', 'Viruses'] });

  render(await search());
  expect(screen.getByRole('checkbox', { name: 'Medical reviewer' })).toBeEnabled();
  expect(screen.queryByRole('checkbox', { name: 'Author' })).not.toBeInTheDocument();
  fireEvent.change(screen.getByLabelText('Add editorial sections'), { target: { value: 'Viruses' } });
  fireEvent.click(screen.getByRole('button', { name: 'Assign Sections' }));
  expect(await screen.findByText('Sections assigned.')).toBeVisible();
  expect(screen.getByText('Current editorial sections: Bacteria, Viruses')).toBeVisible();
  expect(assignEditorialSections).toHaveBeenCalledWith('user_target', 'Viruses');
});
