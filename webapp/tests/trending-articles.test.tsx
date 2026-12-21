import { render, screen } from '@testing-library/react';
import { TrendingArticles } from '@/components/TrendingArticles';

const suggestedArticles = [
  { url: '/articles/alpha', title: 'Alpha' },
  { url: '/articles/beta', title: 'Beta' },
  { url: '/articles/gamma', title: 'Gamma' },
  { url: '/articles/delta', title: 'Delta' },
  { url: '/articles/epsilon', title: 'Epsilon' },
];

test('waits for trending results before rendering a ranked link and distinct suggestions', async () => {
  const originalFetch = global.fetch;
  global.fetch = jest.fn().mockResolvedValue({
    ok: true,
    json: async () => [suggestedArticles[1]],
  });

  try {
    render(<TrendingArticles suggestedArticles={suggestedArticles} />);
    expect(screen.queryAllByRole('link')).toHaveLength(0);

    await screen.findByText('Trending:');
    expect(screen.getAllByRole('link').map(link => link.getAttribute('title'))).toEqual(['Beta', 'Alpha', 'Gamma', 'Delta', 'Epsilon']);
  } finally {
    global.fetch = originalFetch;
  }
});

test('shows suggested articles when the trending request fails', async () => {
  const originalFetch = global.fetch;
  global.fetch = jest.fn().mockRejectedValue(new Error('Network unavailable'));

  try {
    render(<TrendingArticles suggestedArticles={suggestedArticles} />);

    await screen.findByText('Suggested:');
    expect(screen.getAllByRole('link').map(link => link.textContent)).toEqual(['Alpha', 'Beta', 'Gamma', 'Delta', 'Epsilon']);
  } finally {
    global.fetch = originalFetch;
  }
});
