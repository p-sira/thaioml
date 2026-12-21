import { render, screen } from '@testing-library/react';
import { TrendingArticles } from '@/components/TrendingArticles';

const suggestedArticles = [
  { url: '/articles/alpha', title: 'Alpha' },
  { url: '/articles/beta', title: 'Beta' },
  { url: '/articles/gamma', title: 'Gamma' },
];

test('keeps three article links while loading and when trending data overlaps the suggestions', async () => {
  const originalFetch = global.fetch;
  global.fetch = jest.fn().mockResolvedValue({
    ok: true,
    json: async () => [suggestedArticles[1]],
  });

  try {
    render(<TrendingArticles suggestedArticles={suggestedArticles} />);
    expect(screen.getByText('Suggested articles:')).toBeTruthy();
    expect(screen.getAllByRole('link')).toHaveLength(3);

    await screen.findByText('Trending and suggested articles:');
    expect(screen.getAllByRole('link').map(link => link.textContent)).toEqual(['Beta', 'Alpha', 'Gamma']);
  } finally {
    global.fetch = originalFetch;
  }
});
