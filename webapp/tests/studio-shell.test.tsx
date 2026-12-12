import '@testing-library/jest-dom';
import { render, screen } from '@testing-library/react';
import { useUser } from '@clerk/nextjs';
import { redirect } from 'next/navigation';
import StudioDashboard from '@/app/studio/StudioDashboard';
import ContributorRedirect from '@/components/ContributorRedirect';

jest.mock('@clerk/nextjs', () => ({ useUser: jest.fn() }));
jest.mock('next/navigation', () => ({ redirect: jest.fn(() => { throw new Error('redirect'); }), useRouter: jest.fn() }));
jest.mock('@/app/actions/medical', () => ({}));

const originalFetch = global.fetch;
beforeEach(() => {
  global.fetch = jest.fn(() => new Promise<Response>(() => {}));
});
afterEach(() => {
  global.fetch = originalFetch;
});

function viewer(roles: string[] | null, isLoaded = true) {
  jest.mocked(useUser).mockReturnValue({
    isLoaded, user: roles && { id: 'user_test', username: 'sam', publicMetadata: { roles } },
  } as ReturnType<typeof useUser>);
}

it('waits for Clerk and shows the restricted page to readers', () => {
  viewer(null, false);
  const { rerender } = render(<StudioDashboard />);
  expect(screen.getByRole('status')).toHaveTextContent('Loading ThaiOML Studio');
  viewer([]);
  rerender(<StudioDashboard />);
  expect(screen.getByRole('heading', { name: 'Access Restricted' })).toBeVisible();
});

it('returns signed-out visitors to Studio after sign-in', () => {
  viewer(null);
  expect(() => render(<StudioDashboard />)).toThrow('redirect');
  expect(redirect).toHaveBeenCalledWith('/sign-in?redirect_url=%2Fstudio');
});

it('displays the creation action only to eligible users', () => {
  viewer(['reviewer']);
  const { rerender } = render(<StudioDashboard />);
  expect(screen.queryByRole('button', { name: 'New Article' })).toBeNull();
  viewer(['author']);
  rerender(<StudioDashboard />);
  expect(screen.getByRole('button', { name: 'New Article' })).toBeVisible();
});

it('shows user management only to division editors and higher roles', () => {
  viewer(['author', 'reviewer']);
  const { rerender } = render(<StudioDashboard />);
  expect(screen.queryByRole('link', { name: 'Manage Users' })).toBeNull();
  viewer(['section_editor']);
  rerender(<StudioDashboard />);
  expect(screen.queryByRole('link', { name: 'Manage Users' })).toBeNull();
  viewer(['division_editor']);
  rerender(<StudioDashboard />);
  expect(screen.getByRole('link', { name: 'Manage Users' })).toBeVisible();
  viewer(['editor']);
  rerender(<StudioDashboard />);
  expect(screen.getByRole('link', { name: 'Manage Users' })).toHaveAttribute('href', '/studio/users');
  viewer(['admin']);
  rerender(<StudioDashboard />);
  expect(screen.getByRole('link', { name: 'Manage Users' })).toBeVisible();
});

it('keeps the contribution page public while Clerk loads and for non-contributors', () => {
  viewer(null, false);
  const { rerender } = render(<ContributorRedirect />);
  viewer(null);
  rerender(<ContributorRedirect />);
  viewer(['reader']);
  rerender(<ContributorRedirect />);
  expect(redirect).not.toHaveBeenCalledWith('/studio');
});

it.each(['author', 'student_reviewer', 'reviewer', 'section_editor', 'division_editor', 'editor_in_chief', 'editor', 'admin'])('redirects a contributor with the %s role to Studio', role => {
  viewer([role]);
  expect(() => render(<ContributorRedirect />)).toThrow('redirect');
  expect(redirect).toHaveBeenCalledWith('/studio');
});

it('shows editorial guidelines to contributors in Studio', () => {
  viewer(['author']);
  render(<StudioDashboard />);
  expect(screen.getByRole('link', { name: 'Author Guideline' })).toHaveAttribute('href', '/guidelines/author-guideline');
  expect(screen.getByRole('link', { name: 'Reviewer Guideline' })).toHaveAttribute('href', '/guidelines/reviewer-guideline');
  expect(screen.getByRole('link', { name: 'Editor Guideline' })).toHaveAttribute('href', '/guidelines/editor-guideline');
});
