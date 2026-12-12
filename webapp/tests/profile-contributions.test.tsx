import '@testing-library/jest-dom';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import ProfileContributions from '@/app/user/[userId]/ProfileContributions';

const entries = (first: number, count: number) => Array.from({ length: count }, (_, i) => ({
  title: `Article ${first + i}`, url: `/articles/${first + i}`, roles: ['Author'],
}));
const fetchMock = jest.fn();
const originalFetch = global.fetch;
beforeEach(() => { fetchMock.mockReset(); global.fetch = fetchMock; });
afterEach(() => { global.fetch = originalFetch; });

test('fetches only the selected ten-article static page, including the first and last', async () => {
  fetchMock.mockResolvedValueOnce({ ok: true, json: async () => entries(1, 10) })
    .mockResolvedValueOnce({ ok: true, json: async () => entries(991, 10) });
  render(<ProfileContributions userId="user_AbC" total={1000} />);
  await screen.findByRole('link', { name: /Article 1 Author/ });
  expect(screen.getAllByRole('link')).toHaveLength(10);
  expect(screen.getByText('1–10 of 1,000')).toBeInTheDocument();
  expect(fetchMock).toHaveBeenCalledTimes(1);
  expect(fetchMock).toHaveBeenLastCalledWith('/contribution-index/u-user_AbC-1.json', expect.any(Object));
  fireEvent.click(screen.getByRole('button', { name: 'Page 100' }));
  await screen.findByRole('link', { name: /Article 991 Author/ });
  expect(screen.getAllByRole('link')).toHaveLength(10);
  expect(screen.getByText('991–1000 of 1,000')).toBeInTheDocument();
  expect(screen.getByRole('button', { name: 'Page 100' })).toHaveAttribute('aria-current', 'page');
  expect(screen.getByRole('button', { name: 'Next page' })).toBeDisabled();
  expect(fetchMock).toHaveBeenCalledTimes(2);
  expect(fetchMock).toHaveBeenLastCalledWith('/contribution-index/u-user_AbC-100.json', expect.any(Object));
});

test('shows no pagination or request for a contributor without published credits', () => {
  render(<ProfileContributions userId="user_AbC" total={0} />);
  expect(screen.getByText('No published article contributions yet.')).toBeInTheDocument();
  expect(screen.queryByRole('navigation')).not.toBeInTheDocument();
  expect(fetchMock).not.toHaveBeenCalled();
});

test('allows retry of a failed static page request', async () => {
  fetchMock.mockRejectedValueOnce(new Error('offline')).mockResolvedValueOnce({ ok: true, json: async () => entries(1, 1) });
  render(<ProfileContributions userId="user_AbC" total={1} />);
  await screen.findByRole('alert');
  fireEvent.click(screen.getByRole('button', { name: 'Retry' }));
  await waitFor(() => expect(screen.getByRole('link')).toBeInTheDocument());
  expect(fetchMock).toHaveBeenCalledTimes(2);
});
