import '@testing-library/jest-dom';
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import DashboardClient from '@/app/studio/DashboardClient';
import DashboardLoader from '@/app/studio/DashboardLoader';
import { RecordStudioVisit } from '@/app/studio/studio-history';
const fetchBatch = jest.fn();
const fetchPublished = jest.fn();
const originalFetch = globalThis.fetch;

beforeEach(() => {
  fetchBatch.mockReset();
  fetchPublished.mockReset().mockResolvedValue(json([]));
  globalThis.fetch = (input, init) => input === '/studio-articles.json' ? fetchPublished(input, init) : fetchBatch(input, init);
});

afterEach(() => {
  globalThis.fetch = originalFetch;
  window.localStorage.clear();
});

const json = (data: unknown) => ({ ok: true, json: async () => data });

describe('Editorial dashboard', () => {
  const published = [
    { path: 'articles/asthma.md', data: { title: 'Asthma', review_status: 'published', snomed_id: '195967001' } },
    { path: 'articles/glaucoma.md', data: { title: 'Glaucoma', review_status: 'published' } },
  ];
  const draft = { path: 'editorial/glaucoma.md', data: { title: 'Glaucoma', review_status: 'drafting', active_author: 'user_psira' } };

  it.each([
    { roles: ['editor_in_chief'], scope: undefined, data: {} },
    { roles: ['division_editor'], scope: { divisions: ['Ophthalmology'], sections: [] }, data: { editorial_division: ['Ophthalmology'] } },
    { roles: ['section_editor'], scope: { divisions: [], sections: ['Glaucoma'] }, data: { editorial_section: 'Glaucoma' } },
  ])('shows drafts without a personal assignment in Active Articles for $roles', ({ roles, scope, data }) => {
    const article = { ...draft, data: { ...draft.data, ...data, active_author: 'user_someoneelse' } };
    render(<DashboardClient actor={{ userId: 'user_psira', roles, scope }} articles={[article]} publishedArticles={published}
      currentUser="user_psira" isAdmin={false} isEditor isAuthor={false} isReviewer={false} isStudentReviewer={false} />);
    expect(screen.getByRole('button', { name: 'Active Articles 1' })).toBeInTheDocument();
    expect(screen.getByRole('heading', { name: 'Glaucoma' })).toBeInTheDocument();
    expect(screen.queryByRole('heading', { name: 'Asthma' })).not.toBeInTheDocument();
  });

  it('searches both sources, prefers an existing draft, and opens published revisions', async () => {
    fetchPublished.mockResolvedValue(json(published));
    fetchBatch.mockResolvedValue(json({ articles: [draft], hubs: [], nextCursor: null }));
    render(<DashboardLoader currentUser="user_psira" isAdmin isEditor isAuthor isReviewer={false} isStudentReviewer={false} />);
    await screen.findByRole('heading', { name: 'Glaucoma' });
    expect(screen.queryByPlaceholderText('Article filename or slug')).not.toBeInTheDocument();
    const search = screen.getByPlaceholderText('Search articles...');
    fireEvent.change(search, { target: { value: '195967001' } });
    expect(await screen.findByRole('heading', { name: 'Asthma' })).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Revise' })).toHaveAttribute('href', '/studio/editorial/asthma?revise=1');
    expect(screen.getByRole('link', { name: 'Asthma' })).toHaveAttribute('href', '/studio/editorial/asthma?revise=1');
    fireEvent.change(search, { target: { value: '  GLAUCOMA.MD  ' } });
    expect(screen.getAllByRole('article')).toHaveLength(1);
    expect(screen.getByRole('link', { name: 'View / Edit' })).toHaveAttribute('href', '/studio/editorial/glaucoma');
    expect(screen.getByRole('link', { name: 'Glaucoma' })).toHaveAttribute('href', '/studio/editorial/glaucoma');
    fireEvent.change(search, { target: { value: ' aStHmA ' } });
    expect(screen.getAllByRole('article')).toHaveLength(1);
    expect(screen.getByRole('heading', { name: 'Asthma' })).toBeInTheDocument();
    fireEvent.change(search, { target: { value: '' } });
    fireEvent.change(screen.getByRole('combobox'), { target: { value: 'published' } });
    expect(screen.getByRole('heading', { name: 'Asthma' })).toBeInTheDocument();
    expect(screen.queryByRole('heading', { name: 'Glaucoma' })).not.toBeInTheDocument();
  });

  it('does not load published revision entries for non-editors', async () => {
    fetchBatch.mockResolvedValue(json({ articles: [draft], hubs: [], nextCursor: null }));
    render(<DashboardLoader currentUser="user_psira" isAdmin={false} isEditor={false} isAuthor isReviewer={false} isStudentReviewer={false} />);
    await screen.findByRole('heading', { name: 'Glaucoma' });
    expect(fetchPublished).not.toHaveBeenCalled();
    expect(screen.queryByRole('link', { name: 'Revise' })).not.toBeInTheDocument();
  });

  it('returns distinct concepts with a shared synonym from draft and published sources', () => {
    render(<DashboardClient articles={[{ ...draft, data: { ...draft.data, synonyms: ['Shared alias'] } }]}
      publishedArticles={[{ ...published[0], data: { ...published[0].data, synonyms: ['shared-alias'] } }]}
      currentUser="user_psira" isAdmin isEditor isAuthor isReviewer={false} isStudentReviewer={false} />);
    fireEvent.change(screen.getByPlaceholderText('Search articles...'), { target: { value: ' SHARED ALIAS ' } });
    expect(screen.getAllByRole('article')).toHaveLength(2);
    expect(screen.getByRole('heading', { name: 'Glaucoma' })).toBeInTheDocument();
    expect(screen.getByRole('heading', { name: 'Asthma' })).toBeInTheDocument();
  });

  it('refreshes search results and replaces a published match when its draft loads', async () => {
    fetchPublished.mockResolvedValue(json(published));
    const nextCursor = { tree: 'a'.repeat(40), offset: 20 };
    fetchBatch.mockResolvedValueOnce(json({ articles: [], hubs: [], nextCursor }))
      .mockResolvedValueOnce(json({ articles: [draft], hubs: [], nextCursor: null }));
    render(<DashboardLoader currentUser="user_psira" isAdmin isEditor isAuthor isReviewer={false} isStudentReviewer={false} />);
    const search = screen.getByPlaceholderText('Search articles...');
    fireEvent.change(search, { target: { value: 'glaucoma' } });
    expect(await screen.findByRole('link', { name: 'Revise' })).toBeInTheDocument();
    expect(await screen.findByRole('link', { name: 'View / Edit' })).toBeInTheDocument();
    expect(screen.getAllByRole('article')).toHaveLength(1);
    expect(search).toHaveValue('glaucoma');
    expect(fetchBatch).toHaveBeenCalledWith('/api/studio/articles?q=glaucoma', { signal: expect.any(AbortSignal) });
  });

  it('loads an initial batch, reveals 10 cards and refills the buffer using the next cursor', async () => {
    const articles = Array.from({ length: 40 }, (_, index) => ({
      path: `editorial/topic-${index}.md`,
      data: { title: `Topic ${index + 1}`, active_author: 'user_psira', review_status: 'drafting' },
    }));
    const nextCursor = { tree: 'a'.repeat(40), offset: 20 };
    fetchBatch.mockResolvedValueOnce(json({ articles: articles.slice(0, 20), hubs: [], nextCursor }))
      .mockResolvedValueOnce(json({ articles: articles.slice(20), hubs: [], nextCursor: null }));
    render(<DashboardLoader currentUser="user_psira" isAdmin isEditor isAuthor isReviewer={false} isStudentReviewer={false} />);
    await screen.findByRole('heading', { name: 'Topic 10' });
    expect(screen.getAllByRole('article')).toHaveLength(10);
    expect(screen.getByRole('button', { name: 'All articles' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'My Active Articles' })).toBeInTheDocument();
    expect(fetchBatch).toHaveBeenCalledWith('/api/studio/articles', { signal: expect.any(AbortSignal) });
    fireEvent.click(screen.getByRole('button', { name: 'Load more' }));
    await waitFor(() => expect(screen.getByText('Showing 20 of 40 articles')).toBeInTheDocument());
    expect(fetchBatch).toHaveBeenCalledWith(`/api/studio/articles?tree=${nextCursor.tree}&offset=20`, { signal: expect.any(AbortSignal) });
    expect(screen.getAllByRole('article')).toHaveLength(20);
    expect(screen.getByRole('button', { name: 'All articles 40' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'My Active Articles 40' })).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Load more' }));
    expect(screen.getAllByRole('article')).toHaveLength(30);
    expect(screen.getByRole('heading', { name: 'Topic 1' })).toBeInTheDocument();
    expect(fetchBatch).toHaveBeenCalledTimes(2);
  });

  it('keeps five unique recent visits per account and only links currently visible articles', () => {
    const articles = Array.from({ length: 7 }, (_, index) => ({
      path: `editorial/topic-${index}.md`,
      data: { title: `Topic ${index}`, active_author: index === 6 ? 'user_someoneelse' : 'user_psira' },
    }));
    const visit = render(<RecordStudioVisit userId="user_a" path={articles[0].path} />);
    for (const article of [...articles.slice(1), articles[3]]) {
      visit.rerender(<RecordStudioVisit userId="user_a" path={article.path} />);
    }
    visit.rerender(<RecordStudioVisit userId="user_b" path={articles[1].path} />);
    const dashboard = (historyUserId: string) => <DashboardClient historyUserId={historyUserId} articles={articles}
      currentUser="user_psira" isAdmin={false} isEditor={false} isAuthor isReviewer={false} isStudentReviewer={false} />;
    const view = render(dashboard('user_a'));
    const recent = screen.getByRole('region', { name: 'Recently opened' });
    expect(within(recent).getAllByRole('link').map(link => link.textContent)).toEqual(['Topic 3', 'Topic 5', 'Topic 4', 'Topic 2']);
    view.rerender(dashboard('user_b'));
    expect(within(recent).getAllByRole('link').map(link => link.textContent)).toEqual(['Topic 1']);
  });

  it('shows a reload control when the batch request fails', async () => {
    fetchBatch.mockResolvedValueOnce({ ok: false });
    render(<DashboardLoader currentUser="user_psira" isAdmin isEditor isAuthor isReviewer={false} isStudentReviewer={false} />);
    expect(await screen.findByRole('button', { name: 'Reload dashboard' })).toBeInTheDocument();
    expect(fetchBatch).toHaveBeenCalledTimes(1);
  });

  it('does not retry a scoped dashboard HTTP failure as a paged request', async () => {
    fetchBatch.mockResolvedValueOnce({ ok: false, status: 503 });
    render(<DashboardLoader actor={{ userId: 'user_psira', roles: ['division_editor'], scope: { divisions: ['Medicine'], sections: [] } }}
      currentUser="user_psira" isAdmin={false} isEditor isAuthor={false} isReviewer={false} isStudentReviewer={false} />);
    expect(await screen.findByRole('button', { name: 'Reload dashboard' })).toBeInTheDocument();
    expect(fetchBatch).toHaveBeenCalledTimes(1);
  });

  it('uses a paged request if a scoped snapshot stream is interrupted', async () => {
    fetchBatch.mockResolvedValueOnce({ ok: true, json: async () => { throw new Error('Incomplete response'); } })
      .mockResolvedValueOnce(json({ articles: [draft], hubs: [], nextCursor: null }));
    render(<DashboardLoader actor={{ userId: 'user_psira', roles: ['division_editor'], scope: { divisions: ['Medicine'], sections: [] } }}
      currentUser="user_psira" isAdmin={false} isEditor isAuthor isReviewer={false} isStudentReviewer={false} />);
    expect(await screen.findByRole('heading', { name: 'Glaucoma' })).toBeInTheDocument();
    expect(fetchBatch).toHaveBeenCalledTimes(2);
    expect(fetchBatch).toHaveBeenLastCalledWith('/api/studio/articles?paged=1', { signal: expect.any(AbortSignal) });
  });

  it('cancels an outstanding dashboard request when leaving Studio', () => {
    fetchBatch.mockImplementationOnce(() => new Promise(() => {}));
    const view = render(<DashboardLoader currentUser="user_psira" isAdmin={false} isEditor={false} isAuthor isReviewer={false} isStudentReviewer={false} />);
    const { signal } = fetchBatch.mock.calls[0][1];
    expect(signal.aborted).toBe(false);
    view.unmount();
    expect(signal.aborted).toBe(true);
  });

  it('builds folders in the browser from the authorized classification article', async () => {
    fetchBatch.mockResolvedValueOnce(json({
      articles: [
        { path: '409822003.md', data: { title: 'Bacteria' } },
        { path: '65195000.md', data: { title: 'Staphylococcus', active_author: 'user_psira', review_status: 'drafting', id: '65195000', type: 'organism' } },
      ],
      hubs: [{ path: '409822003.md', body: '## Gram-positive bacteria\n- [Staphylococcus](snomed:65195000)' }],
      nextCursor: null,
    }));
    render(<DashboardLoader currentUser="user_psira" isAdmin isEditor isAuthor isReviewer={false} isStudentReviewer={false} />);
    fireEvent.click(await screen.findByRole('button', { name: 'Microbiology 2' }));
    fireEvent.click(screen.getByRole('button', { name: 'Bacteria 2' }));
    expect(screen.getByRole('heading', { name: 'Staphylococcus' })).toBeInTheDocument();
    expect(fetchBatch).toHaveBeenCalledTimes(1);
  });

  it('reveals active drafts incrementally and searches loaded articles', () => {
    const articles = Array.from({ length: 1304 }, (_, index) => ({
      path: `editorial/topic-${index}.md`,
      data: { title: `Topic ${index + 1}`, review_status: 'drafting', active_author: 'user_psira' },
    }));
    render(<DashboardClient articles={articles} currentUser="user_psira" isAdmin isEditor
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
      path: `editorial/topic-${index}.md`,
      data: {
        title: `Topic ${index + 1}`,
        review_status: index % 2 === 0 ? 'drafting' : 'in_review',
        active_author: index === 59 ? 'user_someoneelse' : 'user_psira',
        editorial_division: index < 30 ? ['Medical Science'] : ['Pediatrics'],
        editorial_section: index < 30 ? ['Medical Science / Microbiology'] : [],
      },
    }));
    render(<DashboardClient articles={articles} currentUser="user_psira" isAdmin={false} isEditor={false}
      isAuthor isReviewer={false} isStudentReviewer={false} />);
    expect(screen.getByRole('button', { name: 'All articles 59' })).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Medical Science 30' }));
    fireEvent.click(screen.getByRole('button', { name: 'Microbiology 30' }));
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
