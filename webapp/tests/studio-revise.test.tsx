import '@testing-library/jest-dom';
import { render, screen } from '@testing-library/react';
import { currentUser, type User } from '@clerk/nextjs/server';
import EditorRoute from '@/app/studio/[...slug]/page';
import { getMarkdownFile } from '@/lib/studio-github';
import { parseArticleDocument } from '@/lib/article-document';
import { editorialActor } from '@/lib/editorial-access';
import { prepareEditorialDocument } from '@/lib/editorial-review';

jest.mock('server-only', () => ({}), { virtual: true });
jest.mock('@clerk/nextjs/server', () => ({ currentUser: jest.fn() }));
jest.mock('@/lib/studio-github', () => ({ getMarkdownFile: jest.fn() }));
jest.mock('@/components/cms/Editor', () => ({
  __esModule: true, default: ({ initialContent }: { initialContent: string }) => <div>{initialContent}</div>,
}));
jest.mock('next/navigation', () => ({
  notFound: () => { throw new Error('Not found'); },
  redirect: (url: string) => { throw new Error(`Redirect to ${url}`); },
}));
jest.mock('../public/studio-articles.json', () => [
  { path: 'articles/asthma.md', data: { title: 'Asthma', review_status: 'published', editorial_division: ['Medicine'] } },
]);

const unavailable = { content: null, sha: null, isStaged: false, forbidden: true };
const revise = { revise: '1' };

function openArticle(searchParams: Record<string, string>, slug = 'asthma') {
  return EditorRoute({ params: Promise.resolve({ slug: ['editorial', slug] }), searchParams: Promise.resolve(searchParams) });
}

function signIn(division: string) {
  jest.mocked(currentUser).mockResolvedValue({
    id: 'user_editor', publicMetadata: { roles: ['division_editor'], editorialDivisions: [division] },
  } as unknown as User);
}

beforeEach(() => {
  jest.resetAllMocks();
  signIn('Medicine');
  jest.mocked(getMarkdownFile).mockResolvedValue(unavailable);
});

it.each(['forbidden', 'missing', 'upstream error'])('offers the same public links when the revision is %s', async outcome => {
  if (outcome === 'missing') jest.mocked(getMarkdownFile).mockResolvedValue({ ...unavailable, forbidden: false });
  if (outcome === 'upstream error') jest.mocked(getMarkdownFile).mockRejectedValue(new Error('Private draft details'));
  render(await openArticle(revise));
  expect(screen.getByRole('heading', { name: 'Revision unavailable' })).toBeInTheDocument();
  expect(screen.getByRole('link', { name: 'View published article' })).toHaveAttribute('href', '/articles/asthma');
  expect(screen.getByRole('link', { name: '< Back to Studio' })).toHaveAttribute('href', '/studio');
  expect(screen.queryByText('Private draft details')).not.toBeInTheDocument();
  expect(screen.queryByText(/Editing:/)).not.toBeInTheDocument();
});

it('keeps not found for ordinary requests, unknown articles, and articles outside editorial scope', async () => {
  await expect(openArticle({})).rejects.toThrow('Not found');
  await expect(openArticle(revise, 'unpublished')).rejects.toThrow('Not found');
  signIn('Surgery');
  await expect(openArticle(revise)).rejects.toThrow('Not found');
});

it('opens a revision when the private draft is accessible', async () => {
  jest.mocked(getMarkdownFile).mockResolvedValue({
    content: '---\neditorial_division: [Medicine]\n---\nAuthorized draft',
    sha: 'saved', isStaged: true, forbidden: false,
  });
  render(await openArticle(revise));
  expect(screen.getByText(/Authorized draft/)).toBeInTheDocument();
  expect(screen.queryByRole('heading', { name: 'Revision unavailable' })).not.toBeInTheDocument();
});

it('opens a linked draft by slug without a SNOMED ID', async () => {
  jest.mocked(getMarkdownFile).mockResolvedValue({
    content: '---\neditorial_division: [Medicine]\nreview_status: drafting\n---\nAuthorized draft',
    sha: 'saved', isStaged: true, forbidden: false,
  });
  render(await openArticle({ linked: '1' }, 'helminths'));
  expect(getMarkdownFile).toHaveBeenCalledWith('editorial/helminths.md');
  expect(screen.getByText(/Authorized draft/)).toBeInTheDocument();
});

it.each([
  unavailable,
  { ...unavailable, forbidden: false },
  { ...unavailable, forbidden: false, content: 'Published article', sha: 'published' },
])('returns a linked article to the public URL when the draft is unavailable', async source => {
  jest.mocked(getMarkdownFile).mockResolvedValue(source);
  await expect(openArticle({ linked: '1', view: 'summary' }, 'helminths'))
    .rejects.toThrow('Redirect to /articles/helminths?view=summary');
});

it.each([
  { roles: ['division_editor'], editorialDivisions: ['medicine'] },
  { roles: ['section_editor'], editorialSections: ['medicine / cardiology'] },
])('opens a pitch that scoped editors can save with those editorial labels', async metadata => {
  const id = 'user_Editor1';
  jest.mocked(currentUser).mockResolvedValue({ id, publicMetadata: metadata } as unknown as User);
  jest.mocked(getMarkdownFile).mockResolvedValue({ ...unavailable, forbidden: false });
  render(await openArticle({ title: 'New pitch', snomed_id: '38341003' }, 'new-pitch'));
  const source = screen.getByText(/Begin writing your article here/).textContent!;
  const proposed = parseArticleDocument(source);
  expect(proposed.data.editorial_division).toEqual(['Medicine']);
  if (metadata.editorialSections) expect(proposed.data.editorial_section).toEqual(['Medicine / Cardiology']);
  await expect(prepareEditorialDocument({ previous: null, proposed,
    actor: editorialActor(id, metadata), contributorAccount: async () => ({ roles: [] }) })).resolves.toMatchObject({
    data: { review_status: 'pitch', active_author: id },
  });
});

it('requires an author role or a valid scope to start a pitch', async () => {
  signIn('Unavailable specialty');
  jest.mocked(getMarkdownFile).mockResolvedValue({ ...unavailable, forbidden: false });
  await expect(openArticle({}, 'new-pitch')).rejects.toThrow('Not found');
});
