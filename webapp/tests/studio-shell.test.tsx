import '@testing-library/jest-dom';
import { getSnomedSuggestion } from '@/app/actions/medical';
import { reloadMessage } from '@/lib/studio-version';
import { act, fireEvent, render, screen, within } from '@testing-library/react';
import { useUser } from '@clerk/nextjs';
import { redirect } from 'next/navigation';
import StudioDashboard from '@/app/studio/StudioDashboard';
import ContributorRedirect from '@/components/ContributorRedirect';

jest.mock('@clerk/nextjs', () => ({ useUser: jest.fn() }));
jest.mock('next/navigation', () => ({ redirect: jest.fn(() => { throw new Error('redirect'); }), useRouter: jest.fn() }));
jest.mock('@/app/actions/medical', () => ({ getSnomedSuggestion: jest.fn() }));

const originalFetch = global.fetch;
beforeEach(() => {
  window.sessionStorage.clear();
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

it('lets signed-in readers search missing topics without fetching drafts', async () => {
  jest.mocked(fetch).mockResolvedValue({
    ok: true, json: async () => [{ id: '7832008', label: 'Abdominal aorta', referenceCount: 6 }],
  } as Response);
  viewer(null, false);
  const { rerender } = render(<StudioDashboard />);
  expect(screen.getByRole('status')).toHaveTextContent('Loading ThaiOML Studio');
  viewer([]);
  rerender(<StudioDashboard />);
  expect(screen.getByRole('button', { name: 'Missing Articles' })).toHaveAttribute('aria-pressed', 'true');
  expect(await screen.findByRole('link', { name: 'Abdominal aorta' })).toHaveAttribute('href', '/stub/7832008');
  expect(screen.getByRole('link', { name: 'request author access' })).toBeVisible();
  expect(screen.queryByRole('link', { name: /propose an article/i })).toBeNull();
  fireEvent.change(screen.getByRole('textbox', { name: 'Search missing articles' }), { target: { value: 'other' } });
  expect(screen.getByText('No missing articles match your search.')).toBeVisible();
  expect(jest.mocked(fetch).mock.calls.map(([url]) => url)).toEqual(['/api/studio/missing-articles']);
});

it('opens a prefilled pitch from the tab beside Other Drafts for eligible authors', async () => {
  jest.mocked(fetch).mockImplementation(url => url === '/api/studio/missing-articles'
    ? Promise.resolve({ ok: true, json: async () => [{ id: '7832008', label: 'Abdominal aorta', referenceCount: 6 }] } as Response)
    : new Promise<Response>(() => {}));
  viewer(['author']);
  render(<StudioDashboard />);
  const tabs = within(screen.getByRole('navigation', { name: 'Article views' })).getAllByRole('button');
  expect(tabs.at(-2)).toHaveTextContent('Other Drafts');
  fireEvent.click(tabs.at(-1)!);
  expect(await screen.findByRole('link', { name: 'Propose an article for Abdominal aorta' }))
    .toHaveAttribute('href', '/studio/editorial/abdominal-aorta-7832008?title=Abdominal%20aorta&snomed_id=7832008');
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

it('restores the dashboard query and rejected pitch title without replaying the lookup', async () => {
  viewer(['author']);
  jest.useFakeTimers();
  const open = jest.spyOn(window, 'open').mockReturnValue(null);
  jest.mocked(getSnomedSuggestion).mockRejectedValueOnce(new Error(reloadMessage));
  try {
    const first = render(<StudioDashboard />);
    fireEvent.change(screen.getByLabelText('Search articles'), { target: { value: 'heart' } });
    fireEvent.click(screen.getByRole('button', { name: 'New Article' }));
    fireEvent.change(screen.getByLabelText('Article Title'), { target: { value: 'Heart failure' } });
    fireEvent.click(screen.getByRole('button', { name: 'Create & Edit' }));
    await screen.findByText(/restore your title/);
    fireEvent.change(screen.getByLabelText('Article Title'), { target: { value: 'Heart failure revised' } });
    act(() => jest.advanceTimersByTime(14_000));
    expect(sessionStorage.getItem('thaioml.studio.lastAutoReload')).toBeNull();
    act(() => jest.advanceTimersByTime(2_000));
    expect(sessionStorage.getItem('thaioml.studio.lastAutoReload')).toBeTruthy();
    first.unmount();

    render(<StudioDashboard />);
    await act(async () => jest.advanceTimersByTimeAsync(30));
    expect(screen.getByLabelText('Article Title')).toHaveValue('Heart failure revised');
    fireEvent.click(screen.getByRole('button', { name: 'Cancel' }));
    expect(screen.getByLabelText('Search articles')).toHaveValue('heart');
    expect(getSnomedSuggestion).toHaveBeenCalledTimes(1);
    expect(open).toHaveBeenCalledTimes(1);
  } finally {
    open.mockRestore();
    jest.useRealTimers();
  }
});
