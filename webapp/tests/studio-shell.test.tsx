import '@testing-library/jest-dom';
import { render, screen } from '@testing-library/react';
import { useUser } from '@clerk/nextjs';
import { redirect } from 'next/navigation';
import StudioDashboard from '@/app/studio/StudioDashboard';

jest.mock('@clerk/nextjs', () => ({ useUser: jest.fn() }));
jest.mock('next/navigation', () => ({ redirect: jest.fn(() => { throw new Error('redirect'); }), useRouter: jest.fn() }));
jest.mock('@/app/actions/medical', () => ({}));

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
