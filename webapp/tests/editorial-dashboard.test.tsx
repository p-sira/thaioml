import { chooseSelectOption } from './select-field-helpers';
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
  window.sessionStorage.clear();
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
    expect(screen.getByRole('link', { name: 'Revise' })).toHaveAttribute('target', '_blank');
    expect(screen.getByRole('link', { name: 'Asthma' })).toHaveAttribute('href', '/studio/editorial/asthma?revise=1');
    fireEvent.change(search, { target: { value: '  GLAUCOMA.MD  ' } });
    expect(screen.getAllByRole('article')).toHaveLength(1);
    expect(screen.getByRole('link', { name: 'View / Edit' })).toHaveAttribute('href', '/studio/editorial/glaucoma');
    expect(screen.getByRole('link', { name: 'View / Edit' })).toHaveAttribute('target', '_blank');
    expect(screen.getByRole('link', { name: 'Glaucoma' })).toHaveAttribute('href', '/studio/editorial/glaucoma');
    fireEvent.change(search, { target: { value: ' aStHmA ' } });
    expect(screen.getAllByRole('article')).toHaveLength(1);
    expect(screen.getByRole('heading', { name: 'Asthma' })).toBeInTheDocument();
    fireEvent.change(search, { target: { value: '' } });
    chooseSelectOption(screen.getByRole('combobox', { name: 'Article status' }), 'Published');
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

  it('continues loading assignment fallback pages when Studio is hidden', async () => {
    const tree = 'a'.repeat(40);
    const visibility = jest.spyOn(document, 'visibilityState', 'get').mockReturnValue('visible');
    let finishPage!: (result: unknown) => void;
    const second = { ...draft, path: 'editorial/asthma.md', data: { ...draft.data, title: 'Asthma' } };
    fetchBatch.mockResolvedValueOnce(json({ articles: [draft], hubs: [], nextCursor: { tree, offset: 20 } }))
      .mockImplementationOnce(() => new Promise(resolve => { finishPage = resolve; }))
      .mockResolvedValueOnce(json({ articles: [second], hubs: [], nextCursor: null }));
    try {
      render(<DashboardLoader currentUser="user_psira" isAdmin={false} isEditor={false} isAuthor isReviewer={false} isStudentReviewer={false} />);
      await screen.findByRole('heading', { name: 'Glaucoma' });
      await waitFor(() => expect(fetchBatch).toHaveBeenCalledTimes(2));
      expect(fetchBatch.mock.lastCall[0]).toBe(`/api/studio/articles?tree=${tree}&offset=20`);
      visibility.mockReturnValue('hidden');
      fireEvent(document, new Event('visibilitychange'));
      expect(fetchBatch).toHaveBeenCalledTimes(2);
      finishPage(json({ articles: [], hubs: [], nextCursor: { tree, offset: 40 } }));
      await screen.findByRole('heading', { name: 'Asthma' });
      expect(fetchBatch.mock.lastCall[0]).toBe(`/api/studio/articles?tree=${tree}&offset=40`);
      expect(fetchBatch).toHaveBeenCalledTimes(3);
      expect(screen.getByRole('button', { name: 'My Active Articles 2' })).toBeVisible();
    } finally {
      visibility.mockRestore();
    }
  });

  it('revalidates the dashboard after a save in another article tab', async () => {
    fetchBatch.mockResolvedValueOnce(json({ articles: [draft], hubs: [], nextCursor: null }))
      .mockResolvedValueOnce(json({ articles: [], hubs: [], nextCursor: null }));
    render(<DashboardLoader currentUser="user_psira" isAdmin isEditor isAuthor isReviewer={false} isStudentReviewer={false} />);
    await screen.findByRole('heading', { name: 'Glaucoma' });
    const visibility = jest.spyOn(document, 'visibilityState', 'get').mockReturnValue('hidden');
    try {
      for (const newValue of ['1', '2']) {
        fireEvent(window, new StorageEvent('storage', { key: 'thaioml.studio.changed.user_psira', newValue }));
      }
      expect(fetchBatch).toHaveBeenCalledTimes(1);
      visibility.mockReturnValue('visible');
      fireEvent(document, new Event('visibilitychange'));
    } finally {
      visibility.mockRestore();
    }
    await waitFor(() => expect(fetchBatch).toHaveBeenCalledTimes(2));
    await waitFor(() => expect(screen.queryByRole('heading', { name: 'Glaucoma' })).not.toBeInTheDocument());
  });

  it('finds a newly deployed publication when returning to an open Studio search', async () => {
    const title = 'Iatrogenic abnormal uterine bleeding (AUB-I)';
    const data = { title, synonyms: ['AUB-I'] };
    const pending = { path: 'editorial/aub-i.md', data: { ...data, review_status: 'approved', active_author: 'user_psira' } };
    const deployed = { path: 'articles/aub-i.md', data: { ...data, review_status: 'published' } };
    fetchBatch.mockResolvedValueOnce(json({ articles: [pending], hubs: [], nextCursor: null }))
      .mockResolvedValue(json({ articles: [], hubs: [], nextCursor: null }));
    render(<DashboardLoader currentUser="user_psira" isAdmin isEditor isAuthor isReviewer={false} isStudentReviewer={false} />);
    await screen.findByRole('heading', { name: title });
    const search = screen.getByPlaceholderText('Search articles...');
    fireEvent.change(search, { target: { value: 'AUB-I' } });

    fireEvent(window, new StorageEvent('storage', { key: 'thaioml.studio.changed.user_psira', newValue: 'published' }));
    await screen.findByText('No articles found.');
    expect(fetchPublished).toHaveBeenCalledTimes(2);

    fetchPublished.mockResolvedValue(json([deployed]));
    const visibility = jest.spyOn(document, 'visibilityState', 'get').mockReturnValue('visible');
    try {
      fireEvent(document, new Event('visibilitychange'));
      expect(await screen.findByRole('link', { name: 'Revise' })).toHaveAttribute('href', '/studio/editorial/aub-i?revise=1');
      expect(search).toHaveValue('AUB-I');
    } finally {
      visibility.mockRestore();
    }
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

  it('retries only failed drafts and preserves the search', async () => {
    fetchBatch.mockResolvedValueOnce({ ok: false });
    render(<DashboardLoader currentUser="user_psira" isAdmin isEditor isAuthor isReviewer={false} isStudentReviewer={false} />);
    const retry = await screen.findByRole('button', { name: 'Retry articles' });
    const search = screen.getByPlaceholderText('Search articles...');
    fireEvent.change(search, { target: { value: 'glaucoma' } });
    fetchBatch.mockResolvedValueOnce(json({ articles: [draft], hubs: [], nextCursor: null }));
    fireEvent.click(retry);
    expect(await screen.findByRole('heading', { name: 'Glaucoma' })).toBeVisible();
    expect(search).toHaveValue('glaucoma');
    expect(fetchPublished).toHaveBeenCalledTimes(1);
  });

  it('retries a failed catalog independently of drafts', async () => {
    fetchPublished.mockResolvedValueOnce({ ok: false }).mockResolvedValueOnce(json(published));
    fetchBatch.mockResolvedValueOnce(json({ articles: [draft], hubs: [], nextCursor: null }));
    render(<DashboardLoader currentUser="user_psira" isAdmin isEditor isAuthor isReviewer={false} isStudentReviewer={false} />);
    await screen.findByRole('heading', { name: 'Glaucoma' });
    chooseSelectOption(screen.getByRole('combobox', { name: 'Article status' }), 'Published');
    fireEvent.click(await screen.findByRole('button', { name: 'Retry published articles' }));
    expect(await screen.findByRole('heading', { name: 'Asthma' })).toBeVisible();
    expect(fetchBatch).toHaveBeenCalledTimes(1);
  });

  it('refreshes once per compatible deployment and recovers on an app change', async () => {
    const app = 's1-' + 'a'.repeat(64);
    process.env.NEXT_PUBLIC_STUDIO_BUILD = app + '-1-1';
    let build = process.env.NEXT_PUBLIC_STUDIO_BUILD;
    const fetchData = globalThis.fetch;
    globalThis.fetch = (input, init) => input === '/api/studio/version'
      ? Promise.resolve({ ok: true, headers: { get: () => build } } as unknown as Response)
      : fetchData(input, init);
    fetchBatch.mockResolvedValue(json({ articles: [draft], hubs: [], nextCursor: null }));
    try {
      render(<DashboardLoader currentUser="user_psira" isAdmin isEditor isAuthor isReviewer={false} isStudentReviewer={false} />);
      await screen.findByRole('heading', { name: 'Glaucoma' });
      const search = screen.getByPlaceholderText('Search articles...');
      fireEvent.change(search, { target: { value: 'asthma' } });
      fetchPublished.mockResolvedValue(json(published));
      build = app + '-2-1';
      fireEvent(window, new Event('online'));
      expect(await screen.findByRole('heading', { name: 'Asthma' })).toBeVisible();
      expect(screen.queryByText('Reload the tab')).toBeNull();
      expect(search).toHaveValue('asthma');
      fireEvent(window, new Event('online'));
      await waitFor(() => expect(fetchBatch).toHaveBeenCalledTimes(2));
      build = 's1-' + 'b'.repeat(64) + '-3-1';
      fireEvent(window, new Event('online'));
      expect(await screen.findByText('Reload the tab')).toBeVisible();
      expect(fetchPublished).toHaveBeenCalledTimes(2);
    } finally {
      delete process.env.NEXT_PUBLIC_STUDIO_BUILD;
    }
  });

  it('does not retry a scoped dashboard HTTP failure as a paged request', async () => {
    fetchBatch.mockResolvedValueOnce({ ok: false, status: 503 });
    render(<DashboardLoader actor={{ userId: 'user_psira', roles: ['division_editor'], scope: { divisions: ['Medicine'], sections: [] } }}
      currentUser="user_psira" isAdmin={false} isEditor isAuthor={false} isReviewer={false} isStudentReviewer={false} />);
    expect(await screen.findByRole('button', { name: 'Retry articles' })).toBeInTheDocument();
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

  it('cancels an outstanding dashboard request when leaving Studio', async () => {
    fetchBatch.mockImplementationOnce(() => new Promise(() => {}));
    const view = render(<DashboardLoader currentUser="user_psira" isAdmin={false} isEditor={false} isAuthor isReviewer={false} isStudentReviewer={false} />);
    await waitFor(() => expect(fetchBatch).toHaveBeenCalledTimes(1));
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
    chooseSelectOption(screen.getByRole('combobox', { name: 'Article status' }), 'Drafting');
    expect(screen.getAllByRole('article')).toHaveLength(10);
    fireEvent.change(screen.getByPlaceholderText('Search articles...'), { target: { value: 'Topic 1' } });
    expect(screen.getAllByRole('article')).toHaveLength(6);
    fireEvent.click(screen.getByRole('button', { name: 'Pediatrics 29' }));
    expect(screen.getByText('No articles found.')).toBeInTheDocument();
    fireEvent.change(screen.getByPlaceholderText('Search articles...'), { target: { value: 'Topic 60' } });
    expect(screen.getByText('No articles found.')).toBeInTheDocument();
  });

  it('restores the selected folder, article tab, filter, revealed cards and scroll for the same account', async () => {
    const articles = Array.from({ length: 25 }, (_, index) => ({
      path: `editorial/topic-${index}.md`,
      data: { title: `Topic ${index + 1}`, review_status: 'drafting', editorial_division: 'Medicine' },
    }));
    fetchBatch.mockResolvedValue(json({ articles, hubs: [], nextCursor: null }));
    const dashboard = (currentUser = 'user_psira') => render(<DashboardLoader currentUser={currentUser} isAdmin isEditor isAuthor
      isReviewer={false} isStudentReviewer={false} />);
    const first = dashboard();
    fireEvent.click(await screen.findByRole('button', { name: 'Medicine 25' }));
    fireEvent.click(screen.getByRole('button', { name: 'Other Drafts & Published Articles 25' }));
    chooseSelectOption(screen.getByRole('combobox', { name: 'Article status' }), 'Drafting');
    fireEvent.click(screen.getByRole('button', { name: 'Load more' }));
    expect(screen.getAllByRole('article')).toHaveLength(20);
    const scroll = jest.spyOn(window, 'scrollTo').mockImplementation(() => {});
    const originalScrollY = window.scrollY;
    try {
      Object.defineProperty(window, 'scrollY', { value: 650, configurable: true });
      fireEvent.scroll(window);
      first.unmount();
      const second = dashboard();
      await screen.findByRole('heading', { name: 'Topic 20' });
      expect(screen.getByRole('button', { name: 'Medicine 25' })).toHaveAttribute('aria-current', 'true');
      expect(screen.getByRole('combobox', { name: 'Article status' })).toHaveTextContent('Drafting');
      expect(screen.getAllByRole('article')).toHaveLength(20);
      expect(scroll).toHaveBeenCalledWith({ top: 650, behavior: 'instant' });
      second.unmount();
      dashboard('user_other');
      expect(screen.getByRole('combobox', { name: 'Article status' })).toHaveTextContent('All Statuses');
      expect(await screen.findByRole('button', { name: 'All articles 25' })).toHaveAttribute('aria-current', 'true');
      expect(screen.queryByRole('article')).not.toBeInTheDocument();
    } finally {
      Object.defineProperty(window, 'scrollY', { value: originalScrollY, configurable: true });
      scroll.mockRestore();
    }
  });

  it('refills the revealed card count when returning without a reusable article cache', async () => {
    const articles = Array.from({ length: 30 }, (_, index) => ({
      path: `editorial/topic-${index}.md`,
      data: { title: `Topic ${index + 1}`, review_status: 'drafting', active_author: 'user_psira' },
    }));
    const dashboard = () => render(<DashboardLoader currentUser="user_psira" isAdmin={false} isEditor={false}
      isAuthor isReviewer={false} isStudentReviewer={false} />);
    fetchBatch.mockResolvedValueOnce(json({ articles, hubs: [], nextCursor: null }));
    const first = dashboard();
    await screen.findByRole('heading', { name: 'Topic 10' });
    fireEvent.click(screen.getByRole('button', { name: 'Load more' }));
    fireEvent.click(screen.getByRole('button', { name: 'Load more' }));
    expect(screen.getAllByRole('article')).toHaveLength(30);
    first.unmount();

    const cursor = { tree: 'a'.repeat(40), offset: 20 };
    fetchBatch.mockResolvedValueOnce(json({ articles: articles.slice(0, 20), hubs: [], nextCursor: cursor }))
      .mockResolvedValueOnce(json({ articles: articles.slice(20), hubs: [], nextCursor: null }));
    dashboard();
    await screen.findByRole('heading', { name: 'Topic 30' });
    expect(screen.getAllByRole('article')).toHaveLength(30);
    expect(fetchBatch.mock.lastCall[0]).toBe(`/api/studio/articles?tree=${cursor.tree}&offset=20`);
  });
});

describe('Studio dashboard session cache', () => {
  const tree = 'a'.repeat(40);
  const revision = `${'1'.repeat(64)}.${'2'.repeat(64)}`;
  const newer = `${'1'.repeat(64)}.${'3'.repeat(64)}`;
  const firstShard = 'b'.repeat(40);
  const secondShard = 'c'.repeat(40);
  const changedShard = 'd'.repeat(40);
  const draft = (slug: string, title: string) => ({
    path: `editorial/${slug}.md`, data: { title, active_author: 'user_psira', review_status: 'drafting' },
  });
  const first = draft('first', 'First topic');
  const second = draft('second', 'Second topic');
  const partial = { articles: [first], hubs: [], nextCursor: { tree, offset: 20 } };
  const dashboard = (user = 'user_psira') => render(<DashboardLoader currentUser={user} isAdmin={false} isEditor
    isAuthor isReviewer={false} isStudentReviewer={false} />);
  const batch = (data: unknown, rev = revision, shard?: string, offset?: number, blob?: string) => ({
    ...json(data), headers: { get: (name: string) => ({
      'X-Studio-Revision': rev, 'X-Studio-Shard': shard, 'X-Studio-Offset': offset?.toString(), 'X-Studio-Dashboard-Blob': blob,
    })[name as 'X-Studio-Revision'] ?? null },
  });
  const unchanged = { ...batch(null), status: 204 };
  const notifySave = (user = 'user_psira') => {
    fireEvent(window, new StorageEvent('storage', { key: `thaioml.studio.changed.${user}`, newValue: 'save' }));
  };

  it('filters the complete patched snapshot locally using current draft and collection data', async () => {
    const moved = { ...first, data: { ...first.data, editorial_division: 'Before' } };
    const retained = { ...second, data: { ...second.data, type: 'organism' } };
    const removed = draft('removed', 'Removed topic');
    const added = draft('added', 'New topic');
    fetchBatch.mockResolvedValueOnce(batch({
      articles: [moved, retained, removed], hubs: [], nextCursor: null,
      collections: [{ hubPath: moved.path, collection: { path: ['Old collection'], type: ['organism'] }, targets: ['second'] }],
    }, revision, undefined, undefined, firstShard)).mockResolvedValueOnce(batch({
      patch: {
        articles: [{ ...moved, data: { ...moved.data, editorial_division: 'After' } }, added],
        collections: [{ hubPath: moved.path, collection: { path: ['New collection'], type: ['organism'] }, targets: ['second'] }],
        removed: [removed.path],
      },
    }, newer));
    render(<DashboardLoader currentUser="user_psira" actor={{ userId: 'user_psira', roles: ['editor_in_chief'] }}
      isAdmin={false} isEditor isAuthor={false} isReviewer={false} isStudentReviewer={false} />);
    await screen.findByRole('heading', { name: 'Removed topic' });
    notifySave();
    await screen.findByRole('heading', { name: 'New topic' });
    expect(screen.queryByRole('heading', { name: 'Removed topic' })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /Old collection/ })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /Before/ })).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: /New collection/ }));
    expect(screen.getByRole('heading', { name: 'Second topic' })).toBeInTheDocument();
    expect(screen.queryByRole('heading', { name: 'New topic' })).not.toBeInTheDocument();
    expect(screen.queryByText('Loading more articles…')).not.toBeInTheDocument();
    expect(fetchBatch).toHaveBeenCalledTimes(2);
    expect(fetchBatch.mock.lastCall[1].headers).toMatchObject({ 'X-Studio-Dashboard-Blob': firstShard, 'X-Studio-Revision': revision });

    fetchBatch.mockResolvedValueOnce(batch({
      patch: {
        articles: [{ ...retained, data: { ...retained.data, title: 'Later topic' } }],
        removed: [added.path, moved.path, removed.path],
      },
    }, `${'1'.repeat(64)}.${'4'.repeat(64)}`));
    notifySave();
    await waitFor(() => expect(screen.queryByRole('heading', { name: 'Second topic' })).not.toBeInTheDocument());
    fireEvent.click(screen.getByRole('button', { name: /All articles/ }));
    expect(screen.getByRole('heading', { name: 'Later topic' })).toBeInTheDocument();
    expect(fetchBatch).toHaveBeenCalledTimes(3);

    fetchBatch.mockResolvedValueOnce(batch({
      patch: { articles: [added], removed: [] },
    }, newer)).mockResolvedValueOnce(batch({ articles: [first, added], hubs: [], nextCursor: null }, newer));
    notifySave();
    await screen.findByRole('heading', { name: 'New topic' });
    expect(screen.getByRole('heading', { name: 'First topic' })).toBeInTheDocument();
    expect(screen.queryByRole('heading', { name: 'Later topic' })).not.toBeInTheDocument();
    expect(fetchBatch).toHaveBeenCalledTimes(5);
    expect(fetchBatch.mock.lastCall[1].headers).toBeUndefined();
  });

  it('keeps the current dashboard visible and coalesces saves during a background check', async () => {
    let validate!: (value: unknown) => void;
    fetchBatch.mockResolvedValueOnce(batch({ articles: [first, second], hubs: [], nextCursor: null }, revision, firstShard))
      .mockImplementationOnce(() => new Promise(resolve => { validate = resolve; }))
      .mockResolvedValueOnce(batch({ articles: [second], hubs: [], nextCursor: null }, newer, changedShard));
    dashboard();
    await screen.findByRole('heading', { name: 'First topic' });
    const search = screen.getByPlaceholderText('Search articles...');
    fireEvent.change(search, { target: { value: 'topic' } });

    notifySave('user_other');
    expect(fetchBatch).toHaveBeenCalledTimes(1);
    notifySave();
    expect(fetchBatch.mock.lastCall[1].headers).toMatchObject({ 'X-Studio-Revision': revision, 'X-Studio-Shards': '1' });
    const { signal } = fetchBatch.mock.lastCall[1];
    notifySave();
    notifySave();
    expect(fetchBatch).toHaveBeenCalledTimes(2);
    expect(signal.aborted).toBe(false);
    expect(screen.getByRole('heading', { name: 'First topic' })).toBeVisible();
    expect(screen.getByRole('heading', { name: 'Second topic' })).toBeVisible();
    expect(screen.queryByText('Loading more articles…')).toBeNull();

    validate(unchanged);
    await waitFor(() => expect(screen.queryByRole('heading', { name: 'First topic' })).toBeNull());
    expect(screen.getByRole('heading', { name: 'Second topic' })).toBeVisible();
    expect(search).toHaveValue('topic');
    expect(fetchBatch).toHaveBeenCalledTimes(3);
  });

  it('clears visible and cached drafts if background validation returns forbidden', async () => {
    fetchBatch.mockResolvedValueOnce(batch({ articles: [first], hubs: [], nextCursor: null }, revision, firstShard))
      .mockResolvedValueOnce({ status: 403, ok: false });
    dashboard();
    await screen.findByRole('heading', { name: 'First topic' });
    notifySave();
    await screen.findByText('Unable to load articles.');
    expect(screen.queryByRole('heading', { name: 'First topic' })).toBeNull();
    expect(window.sessionStorage.getItem('thaioml.studio.index')).toBeNull();
  });

  async function conflictDuringSearch(refresh: () => Promise<unknown>) {
    fetchBatch.mockResolvedValueOnce(batch(partial, revision, firstShard))
      .mockResolvedValueOnce(batch({ articles: [second], hubs: [], nextCursor: { tree, offset: 40 } }))
      .mockResolvedValueOnce({ status: 409, ok: false })
      .mockImplementationOnce(refresh);
    dashboard();
    await screen.findByRole('heading', { name: 'First topic' });
    const search = screen.getByPlaceholderText('Search articles...');
    fireEvent.change(search, { target: { value: 'topic' } });
    await screen.findByRole('heading', { name: 'Second topic' });
    fireEvent.click(screen.getByRole('button', { name: 'Load more' }));
    expect(fetchBatch.mock.lastCall[0]).toBe(`/api/studio/articles?q=topic&tree=${tree}&offset=40`);
    return search;
  }

  it('keeps results during search revalidation and restarts from the first page at the new revision', async () => {
    let finishRefresh!: (value: unknown) => void;
    const search = await conflictDuringSearch(() => new Promise(resolve => { finishRefresh = resolve; }));
    await waitFor(() => expect(fetchBatch).toHaveBeenCalledTimes(4));
    expect(fetchBatch.mock.lastCall).toEqual(['/api/studio/articles', expect.objectContaining({
      headers: expect.objectContaining({ 'X-Studio-Revision': revision }),
    })]);
    expect(screen.getByRole('heading', { name: 'Second topic' })).toBeVisible();
    expect(screen.queryByRole('button', { name: 'Load more' })).not.toBeInTheDocument();

    const newCursor = { tree: 'e'.repeat(40), offset: 20 };
    const third = draft('third', 'Third topic');
    fetchBatch.mockResolvedValueOnce(batch({ articles: [third], hubs: [], nextCursor: null }, newer));
    finishRefresh(batch({ ...partial, nextCursor: newCursor }, newer, firstShard));
    await screen.findByRole('heading', { name: 'Third topic' });
    expect(search).toHaveValue('topic');
    expect(fetchBatch.mock.lastCall).toEqual(['/api/studio/articles?q=topic', expect.objectContaining({
      headers: expect.objectContaining({ 'X-Studio-Revision': newer }),
    })]);
    expect(screen.queryByRole('heading', { name: 'Second topic' })).not.toBeInTheDocument();
    expect(fetchBatch).toHaveBeenCalledTimes(5);
  });

  it.each(['failed', 'unchanged'] as const)('offers a retry and keeps search pagination paused after a %s revision check', async outcome => {
    const search = await conflictDuringSearch(async () => outcome === 'unchanged' ? unchanged : { ok: false, status: 503 });
    expect(await screen.findByRole('button', { name: 'Retry articles' })).toBeVisible();
    expect(screen.getByRole('heading', { name: 'Second topic' })).toBeVisible();
    expect(search).toHaveValue('topic');
    expect(screen.queryByRole('button', { name: 'Load more' })).not.toBeInTheDocument();
    expect(fetchBatch).toHaveBeenCalledTimes(4);
    fetchBatch.mockResolvedValueOnce(batch({ articles: [first], hubs: [], nextCursor: null }, newer));
    fireEvent.click(screen.getByRole('button', { name: 'Retry articles' }));
    await waitFor(() => expect(screen.queryByRole('heading', { name: 'Second topic' })).toBeNull());
    expect(fetchBatch.mock.lastCall[0]).toBe('/api/studio/articles');
    expect(search).toHaveValue('topic');
  });

  it.each([401, 403])('clears protected search results and cache when revalidation returns %s', async status => {
    const search = await conflictDuringSearch(async () => ({ ok: false, status }));
    expect(await screen.findByRole('button', { name: 'Retry articles' })).toBeVisible();
    expect(screen.queryByRole('heading', { name: 'Second topic' })).not.toBeInTheDocument();
    expect(screen.queryByRole('heading', { name: 'First topic' })).not.toBeInTheDocument();
    expect(window.sessionStorage.getItem('thaioml.studio.index')).toBeNull();
    expect(search).toHaveValue('topic');
    expect(fetchBatch).toHaveBeenCalledTimes(4);
  });

  it('validates a partial cache before displaying it and resumes from the saved cursor', async () => {
    fetchBatch.mockResolvedValueOnce(batch(partial, revision, firstShard));
    const firstVisit = dashboard();
    await screen.findByRole('heading', { name: 'First topic' });
    firstVisit.unmount();

    let validate!: (value: unknown) => void;
    fetchBatch.mockImplementationOnce(() => new Promise(resolve => { validate = resolve; }))
      .mockResolvedValueOnce(batch({ articles: [second], hubs: [], nextCursor: null }, revision, secondShard, 20));
    const secondVisit = dashboard();
    expect(screen.queryByRole('heading', { name: 'First topic' })).toBeNull();
    await waitFor(() => expect(fetchBatch).toHaveBeenCalledTimes(2));
    validate(unchanged);
    await screen.findByRole('heading', { name: 'First topic' });
    expect(fetchBatch).toHaveBeenCalledTimes(2);
    expect(screen.getByRole('button', { name: 'All articles' })).toBeVisible();
    fireEvent.click(screen.getByRole('button', { name: 'Load more' }));
    await screen.findByRole('heading', { name: 'Second topic' });
    expect(fetchBatch.mock.lastCall[0]).toBe(`/api/studio/articles?tree=${tree}&offset=20`);
    expect(screen.getByRole('button', { name: 'All articles 2' })).toBeVisible();
    secondVisit.unmount();

    fetchBatch.mockResolvedValueOnce(unchanged);
    dashboard();
    expect(await screen.findByRole('button', { name: 'My Active Articles 2' })).toBeVisible();
    expect(fetchBatch).toHaveBeenCalledTimes(4);
  });

  it('replaces a cached partial index with a complete snapshot on revalidation', async () => {
    fetchBatch.mockResolvedValueOnce(batch(partial, revision, firstShard))
      .mockResolvedValueOnce(batch({
        articles: [first, second], hubs: [], nextCursor: null,
        index: { pages: [0, 1], shards: [firstShard, secondShard] },
      }, newer));
    dashboard();
    await screen.findByRole('heading', { name: 'First topic' });
    expect(screen.getByText('Totals appear after all articles load.')).toBeVisible();
    notifySave();
    await screen.findByRole('heading', { name: 'Second topic' });
    expect(screen.getByRole('button', { name: 'My Active Articles 2' })).toBeVisible();
    expect(fetchBatch.mock.lastCall).toEqual(['/api/studio/articles', expect.objectContaining({
      headers: { 'X-Studio-Revision': revision, 'X-Studio-Shards': '1', 'X-Studio-Snapshot': '1' },
    })]);
    expect(fetchBatch).toHaveBeenCalledTimes(2);
  });

  it.each(['return visit', 'cross-tab save'])('updates only the changed snapshot shard after a %s', async reason => {
    fetchBatch.mockResolvedValueOnce(batch({
      articles: [first, second], hubs: [], nextCursor: null,
      index: { pages: [0, 1], shards: [firstShard, secondShard] },
    }));
    const view = dashboard();
    await screen.findByRole('heading', { name: 'Second topic' });
    if (reason === 'return visit') view.unmount();

    fetchBatch.mockResolvedValueOnce(batch({ layout: { tree, shards: [changedShard, secondShard] } }, newer))
      .mockResolvedValueOnce(batch({ articles: [draft('first', 'Updated topic')], hubs: [], nextCursor: { tree, offset: 20 } }, newer, changedShard));
    if (reason === 'return visit') dashboard();
    else notifySave();
    await screen.findByRole('heading', { name: 'Updated topic' });
    expect(screen.queryByRole('heading', { name: 'First topic' })).toBeNull();
    expect(screen.getByRole('heading', { name: 'Second topic' })).toBeVisible();
    expect(screen.getByRole('button', { name: 'All articles 2' })).toBeVisible();
    expect(fetchBatch.mock.lastCall[0]).toBe(`/api/studio/articles?tree=${tree}&offset=0&paged=1`);
    expect(fetchBatch).toHaveBeenCalledTimes(3);
  });

  it('requests status candidates and preserves the unfiltered browsing cursor', async () => {
    const review = { ...second, data: { ...second.data, review_status: 'in_review' } };
    fetchBatch.mockResolvedValueOnce(batch(partial, revision, firstShard))
      .mockResolvedValueOnce(batch({ articles: [review], hubs: [], nextCursor: null }, revision, secondShard, 40));
    dashboard();
    await screen.findByRole('heading', { name: 'First topic' });
    const filter = screen.getByRole('combobox', { name: 'Article status' });
    chooseSelectOption(filter, 'In review');
    await screen.findByRole('heading', { name: 'Second topic' });
    expect(screen.queryByRole('heading', { name: 'First topic' })).toBeNull();
    expect(fetchBatch.mock.lastCall).toEqual(['/api/studio/articles?status=in_review', {
      signal: expect.any(AbortSignal), headers: { 'X-Studio-Revision': revision, 'X-Studio-Skip': '0' },
    }]);
    chooseSelectOption(filter, 'All Statuses');
    expect(screen.getByRole('heading', { name: 'First topic' })).toBeVisible();
    expect(screen.getByRole('button', { name: 'Load more' })).toBeVisible();
  });

  it('reuses a normalized search across visits while keeping the browsing cursor', async () => {
    fetchBatch.mockResolvedValueOnce(batch(partial, revision, firstShard))
      .mockResolvedValueOnce(batch({ articles: [second], hubs: [], nextCursor: null }, revision, secondShard, 20));
    const view = dashboard();
    await screen.findByRole('heading', { name: 'First topic' });
    fireEvent.change(screen.getByPlaceholderText('Search articles...'), { target: { value: 'SECOND-topic' } });
    await screen.findByRole('heading', { name: 'Second topic' });
    expect(fetchBatch.mock.lastCall[1].headers).toMatchObject({ 'X-Studio-Skip': '0' });
    view.unmount();

    fetchBatch.mockResolvedValueOnce(unchanged)
      .mockResolvedValueOnce(batch({ articles: [], hubs: [], nextCursor: null }));
    dashboard();
    expect(screen.getByPlaceholderText('Search articles...')).toHaveValue('SECOND-topic');
    await screen.findByRole('heading', { name: 'Second topic' });
    expect(screen.queryByRole('heading', { name: 'First topic' })).toBeNull();
    fireEvent.change(screen.getByPlaceholderText('Search articles...'), { target: { value: 'second topic' } });
    expect(screen.getByRole('heading', { name: 'Second topic' })).toBeVisible();
    expect(screen.getByText('Showing 1 of 1 articles')).toBeVisible();
    expect(fetchBatch).toHaveBeenCalledTimes(3);
    fireEvent.change(screen.getByPlaceholderText('Search articles...'), { target: { value: 'second' } });
    await waitFor(() => expect(fetchBatch.mock.lastCall[1].headers).toMatchObject({ 'X-Studio-Skip': '0,1' }));
    expect(screen.getByRole('heading', { name: 'Second topic' })).toBeVisible();
  });

  it('reuses verified search shards across a changed revision', async () => {
    fetchBatch.mockResolvedValueOnce(batch(partial, revision, firstShard))
      .mockResolvedValueOnce(batch({ articles: [second], hubs: [], nextCursor: null }, revision, secondShard, 20));
    const view = dashboard();
    await screen.findByRole('heading', { name: 'First topic' });
    fireEvent.change(screen.getByPlaceholderText('Search articles...'), { target: { value: 'second topic' } });
    await screen.findByRole('heading', { name: 'Second topic' });
    view.unmount();

    fetchBatch.mockResolvedValueOnce(batch({ layout: { tree, shards: [firstShard, secondShard, changedShard] } }, newer))
      .mockResolvedValueOnce(batch({ articles: [], hubs: [], nextCursor: null }, newer));
    dashboard();
    await screen.findByRole('heading', { name: 'Second topic' });
    await waitFor(() => expect(fetchBatch.mock.lastCall[1].headers).toMatchObject({ 'X-Studio-Skip': '0,1' }));
    expect(fetchBatch).toHaveBeenCalledTimes(4);
  });

  it('discards the last account’s cache when switching accounts', async () => {
    fetchBatch.mockResolvedValueOnce(batch(partial, revision, firstShard));
    const view = dashboard();
    await screen.findByRole('heading', { name: 'First topic' });
    view.unmount();

    fetchBatch.mockResolvedValueOnce(batch({ articles: [], hubs: [], nextCursor: null }));
    dashboard('user_other');
    await screen.findByText('No articles found.');
    expect(fetchBatch.mock.lastCall[1]).toEqual({ signal: expect.any(AbortSignal) });
    expect(window.sessionStorage.getItem('thaioml.studio.index')).not.toContain('First topic');
  });

  it('stores collection membership and never saves a classification article body', async () => {
    const hub = { ...draft('409822003', 'Bacteria'), data: { ...first.data, title: 'Bacteria' } };
    const member = { ...draft('65195000', 'Staphylococcus'), data: { ...first.data, title: 'Staphylococcus', id: '65195000', type: 'organism' } };
    fetchBatch.mockResolvedValueOnce(batch({
      articles: [hub, member], nextCursor: null,
      hubs: [{ path: hub.path, body: '# Private body\n\n## Gram-positive bacteria\n- [Staphylococcus](snomed:65195000)' }],
    }));
    const view = dashboard();
    await screen.findByRole('heading', { name: 'Staphylococcus' });
    const stored = window.sessionStorage.getItem('thaioml.studio.index');
    expect(stored).toContain('65195000');
    expect(stored).not.toContain('Private body');
    view.unmount();
    fetchBatch.mockResolvedValueOnce(unchanged);
    dashboard();
    fireEvent.click(await screen.findByRole('button', { name: 'Microbiology 2' }));
    fireEvent.click(screen.getByRole('button', { name: 'Bacteria 2' }));
    expect(screen.getByRole('heading', { name: 'Staphylococcus' })).toBeVisible();
  });

  it('loads normally when session storage is unavailable', async () => {
    const storage = jest.spyOn(Storage.prototype, 'setItem').mockImplementation(() => { throw new Error('Quota exceeded'); });
    try {
      fetchBatch.mockResolvedValueOnce(batch(partial, revision, firstShard));
      const view = dashboard();
      await screen.findByRole('heading', { name: 'First topic' });
      view.unmount();
      fetchBatch.mockResolvedValueOnce(batch(partial, revision, firstShard));
      dashboard();
      await screen.findByRole('heading', { name: 'First topic' });
      expect(fetchBatch.mock.lastCall[1]).toEqual({ signal: expect.any(AbortSignal) });
    } finally {
      storage.mockRestore();
    }
  });

  it('discards an incompatible entry before making the initial request', async () => {
    window.sessionStorage.setItem('thaioml.studio.index', '{"version":0}');
    fetchBatch.mockResolvedValueOnce(batch(partial, revision, firstShard));
    dashboard();
    await screen.findByRole('heading', { name: 'First topic' });
    expect(fetchBatch.mock.lastCall[1]).toEqual({ signal: expect.any(AbortSignal) });
    expect(window.sessionStorage.getItem('thaioml.studio.index')).not.toContain('"version":0');
  });

  it('resumes at the last successful cursor after an interrupted batch', async () => {
    fetchBatch.mockResolvedValueOnce(batch(partial, revision, firstShard))
      .mockImplementationOnce(() => new Promise(() => {}));
    const view = dashboard();
    await screen.findByRole('heading', { name: 'First topic' });
    fireEvent.click(screen.getByRole('button', { name: 'Load more' }));
    const interrupted = fetchBatch.mock.lastCall[1].signal;
    view.unmount();
    expect(interrupted.aborted).toBe(true);

    fetchBatch.mockResolvedValueOnce(unchanged)
      .mockResolvedValueOnce(batch({ articles: [second], hubs: [], nextCursor: null }, revision, secondShard));
    dashboard();
    await screen.findByRole('heading', { name: 'First topic' });
    fireEvent.click(screen.getByRole('button', { name: 'Load more' }));
    await screen.findByRole('heading', { name: 'Second topic' });
    expect(fetchBatch.mock.lastCall[0]).toBe(`/api/studio/articles?tree=${tree}&offset=20`);
  });
});
