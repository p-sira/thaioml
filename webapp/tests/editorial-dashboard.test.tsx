import '@testing-library/jest-dom';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import DashboardClient from '@/app/editorial/DashboardClient';
import DashboardLoader from '@/app/editorial/DashboardLoader';
import { listEditorialArticles } from '@/app/actions/github';

jest.mock('@/app/actions/github', () => ({ listEditorialArticles: jest.fn() }));

describe('Editorial dashboard', () => {
  it('loads an initial batch, reveals 10 cards and refills the buffer using the next cursor', async () => {
    const articles = Array.from({ length: 40 }, (_, index) => ({
      path: `webapp/content/docs/editorial/topic-${index}.md`,
      data: { title: `Topic ${index + 1}`, active_author: 'psira', review_status: 'drafting' },
    }));
    const nextCursor = { tree: 'current-tree', offset: 20 };
    jest.mocked(listEditorialArticles).mockResolvedValueOnce({ articles: articles.slice(0, 20), collections: [], nextCursor })
      .mockResolvedValueOnce({ articles: articles.slice(20), collections: [], nextCursor: null });
    render(<DashboardLoader currentUser="psira" isAdmin isEditor isAuthor isReviewer={false} isStudentReviewer={false} />);
    await screen.findByRole('heading', { name: 'Topic 10' });
    expect(screen.getAllByRole('article')).toHaveLength(10);
    expect(listEditorialArticles).toHaveBeenCalledWith(null, 20);
    fireEvent.click(screen.getByRole('button', { name: 'Load more' }));
    await waitFor(() => expect(screen.getByText('Showing 20 of 40 articles')).toBeInTheDocument());
    expect(listEditorialArticles).toHaveBeenCalledWith(nextCursor, 20);
    expect(screen.getAllByRole('article')).toHaveLength(20);
    fireEvent.click(screen.getByRole('button', { name: 'Load more' }));
    expect(screen.getAllByRole('article')).toHaveLength(30);
    expect(screen.getByRole('heading', { name: 'Topic 1' })).toBeInTheDocument();
    expect(listEditorialArticles).toHaveBeenCalledTimes(2);
  });

  it('retries a failed batch at the same cursor with a smaller limit', async () => {
    jest.mocked(listEditorialArticles).mockClear().mockRejectedValueOnce(new Error('Request failed'))
      .mockResolvedValueOnce({ articles: [{ path: 'topic.md', data: { title: 'Topic', active_author: 'psira' } }], collections: [], nextCursor: null });
    render(<DashboardLoader currentUser="psira" isAdmin isEditor isAuthor isReviewer={false} isStudentReviewer={false} />);
    await screen.findByRole('heading', { name: 'Topic' });
    expect(jest.mocked(listEditorialArticles).mock.calls).toEqual([[null, 20], [null, 10]]);
  });

  it('reveals active drafts incrementally and searches loaded articles', () => {
    const articles = Array.from({ length: 1304 }, (_, index) => ({
      path: `webapp/content/docs/editorial/topic-${index}.md`,
      data: { title: `Topic ${index + 1}`, review_status: 'drafting', active_author: 'psira' },
    }));
    render(<DashboardClient articles={articles} currentUser="psira" isAdmin isEditor
      isAuthor={false} isReviewer={false} isStudentReviewer={false} />);
    expect(screen.getAllByRole('article')).toHaveLength(10);
    expect(screen.getByText('Showing 10 of 1304 articles')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Load more' }));
    expect(screen.getAllByRole('article')).toHaveLength(20);
    expect(screen.getByRole('heading', { name: 'Topic 20' })).toBeInTheDocument();
    fireEvent.change(screen.getByPlaceholderText('Search articles...'), { target: { value: 'Topic 1304' } });
    expect(screen.getAllByRole('article')).toHaveLength(1);
    expect(screen.getByRole('heading', { name: 'Topic 1304' })).toBeInTheDocument();
  });

  it('combines folder membership with search, status, pagination and the viewer’s assignments', () => {
    const articles = Array.from({ length: 60 }, (_, index) => ({
      path: `webapp/content/docs/editorial/topic-${index}.md`,
      data: {
        title: `Topic ${index + 1}`,
        review_status: index % 2 === 0 ? 'drafting' : 'in_review',
        active_author: index === 59 ? 'someone-else' : 'psira',
        specialty: index < 30 ? ['Microbiology'] : ['Pediatrics'],
        editorial_section: index < 30 ? ['Bacteria'] : [],
      },
    }));
    render(<DashboardClient articles={articles} currentUser="psira" isAdmin={false} isEditor={false}
      isAuthor isReviewer={false} isStudentReviewer={false} />);
    expect(screen.getByRole('button', { name: 'All articles 59' })).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Microbiology 30' }));
    fireEvent.click(screen.getByRole('button', { name: 'Bacteria 30' }));
    expect(screen.getByText('Showing 10 of 30 articles')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Load more' }));
    expect(screen.getAllByRole('article')).toHaveLength(20);
    fireEvent.change(screen.getByRole('combobox'), { target: { value: 'drafting' } });
    expect(screen.getAllByRole('article')).toHaveLength(10);
    fireEvent.change(screen.getByPlaceholderText('Search articles...'), { target: { value: 'Topic 1' } });
    expect(screen.getAllByRole('article')).toHaveLength(6);
    fireEvent.click(screen.getByRole('button', { name: 'Pediatrics 29' }));
    expect(screen.getByText('No articles found.')).toBeInTheDocument();
    fireEvent.change(screen.getByPlaceholderText('Search articles...'), { target: { value: 'Topic 60' } });
    expect(screen.getByText('No articles found.')).toBeInTheDocument();
  });
});
