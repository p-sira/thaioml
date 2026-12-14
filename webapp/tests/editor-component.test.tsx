import '@testing-library/jest-dom';
import { act, render, screen, fireEvent, waitFor, within } from '@testing-library/react';
import Editor from '@/components/cms/Editor';
import * as githubActions from '@/app/actions/github';
import { getSnomedSuggestion } from '@/app/actions/medical';
import { EditorView } from '@codemirror/view';
import { EditorState } from '@codemirror/state';
import type { Editor as TiptapEditor } from '@tiptap/core';
import { parseArticleDocument, stringifyArticleDocument } from '@/lib/article-document';

// Mock useRouter
jest.mock('next/navigation', () => ({
  useRouter: () => ({
    push: jest.fn(),
  }),
}));

// Mock GitHub server actions
jest.mock('@/app/actions/github', () => ({
  saveMarkdownFile: jest.fn(async (_path: string, content: string) => ({ success: true, content, sha: 'saved-sha' })),
  moveMarkdownFile: jest.fn(),
  loadArticleComparison: jest.fn(),
}));

// Mock medical actions
jest.mock('@/app/actions/medical', () => ({
  autoLinkContent: jest.fn().mockResolvedValue('Updated markdown'),
  getSnomedSuggestion: jest.fn().mockResolvedValue({
    candidates: [{ id: '38341003', term: 'Hypertension', fsn: 'Hypertension (disorder)' }],
  }),
}));

describe('Editor Component Integration', () => {
  const sampleMarkdown = `---
title: "Management of Essential Hypertension"
snomed_id: "38341003"
abstract: "Clinical guideline summary"
review_status: drafting
active_author: "user_authorSomchai"
contributor_names: {user_authorSomchai: Dr Somchai}
comments:
  - id: "comment_test_1"
    createdAt: "2026-10-08T10:00:00.000Z"
    author:
      id: "usr_rev_1"
      name: "Dr. Reviewer"
      username: "reviewer1"
    content: "Consider adding renal function contraindications."
    highlightedText: "ACE inhibitors first-line"
    status: "open"
    resolvedBy: null
    resolvedAt: null
    replies: []
---

# Management of Essential Hypertension

For stage 1 hypertension, <mark data-comment-id="comment_test_1">ACE inhibitors first-line</mark> therapy is indicated.
`;

  const mockCurrentUser = {
    id: 'user_editor_sira',
    name: 'Sira Editor',
    username: 'p-sira',
    avatar: 'https://example.com/avatar.jpg',
    role: 'editor',
  };

  it('edits the shared title from either location and saves it only in frontmatter', async () => {
    const { container } = render(<Editor initialContent={sampleMarkdown} filePath="editorial/test.md" isEditor currentUser={mockCurrentUser} />);
    const heading = screen.getByLabelText('Article heading');
    const metadata = screen.getByLabelText('Title');
    expect(container.querySelector('.ProseMirror h1')).toBeNull();
    fireEvent.change(heading, { target: { value: 'Hypertension' } });
    expect(metadata).toHaveValue('Hypertension');
    fireEvent.change(metadata, { target: { value: 'Essential hypertension' } });
    expect(heading).toHaveValue('Essential hypertension');
    fireEvent.click(screen.getByRole('button', { name: 'Markdown' }));
    const view = EditorView.findFromDOM(screen.getByLabelText('Article Markdown'))!;
    expect(view.state.doc.toString()).not.toContain('# Management of Essential Hypertension');
    expect(screen.getByLabelText('Article heading')).toHaveValue('Essential hypertension');
    fireEvent.click(screen.getByRole('button', { name: /save to github/i }));
    await waitFor(() => expect(githubActions.saveMarkdownFile).toHaveBeenCalledTimes(1));
    const saved = parseArticleDocument(jest.mocked(githubActions.saveMarkdownFile).mock.calls[0][1]);
    expect(saved.data.title).toBe('Essential hypertension');
    expect(saved.content).toBe(parseArticleDocument(sampleMarkdown).content.replace('# Management of Essential Hypertension\n\n', ''));
  });

  it('renders automatic mappings without rewriting Markdown and removes all occurrences together', async () => {
    const body = '# MS\n\nMS, **MS**, MS disease, MSs, ms, Self, `MS`, [MS](/existing).\n';
    const source = stringifyArticleDocument(body, {
      title: 'Draft', review_status: 'drafting', snomed_id: '789',
      snomed_links: { MS: '123 | Multiple sclerosis', 'MS disease': '456 | Other concept', Self: '789 | Self' },
    });
    const { container } = render(<Editor initialContent={source} filePath="editorial/test.md" isEditor currentUser={mockCurrentUser} />);
    const occurrences = () => container.querySelectorAll('.ProseMirror [data-snomed-mapping="MS"]');
    await waitFor(() => expect(occurrences()).toHaveLength(2));
    expect(occurrences()[0]).toHaveAttribute('title', 'Multiple sclerosis (SNOMED CT 123)');
    expect(container.querySelectorAll('.ProseMirror [data-snomed-mapping]')).toHaveLength(3);
    fireEvent.mouseMove(occurrences()[0]);
    expect(screen.getByRole('link', { name: /SNOMED: Multiple sclerosis/i })).toHaveAttribute('href', '/studio/concept/123');
    fireEvent.click(screen.getByRole('button', { name: 'Remove mapping' }));
    expect(occurrences()).toHaveLength(0);
    expect(container.querySelectorAll('.ProseMirror [data-snomed-mapping]')).toHaveLength(1);
    fireEvent.click(screen.getByRole('button', { name: /save to github/i }));
    await waitFor(() => expect(githubActions.saveMarkdownFile).toHaveBeenCalledTimes(1));
    const saved = parseArticleDocument(jest.mocked(githubActions.saveMarkdownFile).mock.calls[0][1]);
    expect(saved.content).toBe(body);
    expect(saved.data.snomed_links).toEqual({ 'MS disease': '456 | Other concept', Self: '789 | Self' });
  });

  it('keeps the current concept until an ambiguous metadata suggestion is selected', async () => {
    jest.mocked(getSnomedSuggestion).mockResolvedValueOnce({
      candidates: [
        { id: '123', term: 'First', fsn: 'First (disorder)' },
        { id: '456', term: 'Second', fsn: 'Second (procedure)' },
      ],
    });
    render(<Editor initialContent={sampleMarkdown} filePath="editorial/hypertension.md" isEditor currentUser={mockCurrentUser} />);
    fireEvent.click(await screen.findByRole('button', { name: 'Metadata' }));
    const input = screen.getByLabelText('SNOMED Concept ID');
    fireEvent.click(screen.getByTitle('Auto-suggest SNOMED ID based on Title'));
    const second = await screen.findByRole('button', { name: /Second \(procedure\)/ });
    expect(input).toHaveValue('38341003');
    fireEvent.click(second);
    expect(input).toHaveValue('456');
    expect(second).not.toBeInTheDocument();
  });

  beforeEach(() => {
    jest.clearAllMocks();
    localStorage.clear();
  });

  it('compares against the published body by default and can switch to the reviewed body', async () => {
    const body = '# Heading\n\nUse aspirin for treatment.\n\n[Drug](snomed:123) is **important**.\n';
    const edited = body.replace('aspirin', 'ibuprofen').replace('snomed:123', 'snomed:456').replace('**important**', '*important*');
    const source = stringifyArticleDocument(body, { title: 'Draft', review_status: 'drafting', review_history: [
      { reviewer: 'user_prof', kind: 'professional', revision: 'a'.repeat(64), reviewed_at: '2026-12-10T12:00:00Z', recorded_by: 'user_prof' },
    ] });
    jest.mocked(githubActions.loadArticleComparison).mockImplementation(async (_path, base) => ({
      success: true, comparison: base === 'published' ? { body } : { body: edited, reviewedAt: '2026-12-10T12:00:00Z' },
    }));
    const { container } = render(<Editor initialContent={source} initialSha="saved-sha" initialIsStaged filePath="editorial/test.md" isEditor currentUser={mockCurrentUser} />);
    const toggle = screen.getByRole('button', { name: 'Show changes' });
    const rich = () => container.querySelector('.ProseMirror')!;
    fireEvent.click(toggle);
    expect(await screen.findByText('No changes in the rich-text body.')).toBeVisible();
    expect(screen.getByLabelText('Compare with')).toHaveValue('published');
    expect(rich()).toHaveAttribute('contenteditable', 'false');
    fireEvent.click(toggle);
    expect(rich()).toHaveAttribute('contenteditable', 'true');

    fireEvent.click(screen.getByRole('button', { name: 'Markdown' }));
    const view = EditorView.findFromDOM(screen.getByLabelText('Article Markdown'))!;
    act(() => view.dispatch({ changes: { from: 0, to: view.state.doc.length, insert: edited } }));
    fireEvent.click(screen.getByRole('button', { name: 'Markdown' }));
    fireEvent.click(screen.getByRole('button', { name: 'Show changes' }));
    expect(screen.getByRole('button', { name: 'Show changes' })).toHaveAttribute('aria-pressed', 'true');
    await screen.findByText('Added or changed');
    const removed = Array.from(rich().querySelectorAll('.article-diff-removed'));
    expect(removed.map(node => node.textContent).join(' ')).toContain('aspirin');
    expect(removed.some(node => node.getAttribute('title')?.includes('snomed:123'))).toBe(true);
    expect(Array.from(rich().querySelectorAll('.article-diff-added')).map(node => node.textContent).join(' ')).toContain('ibuprofen');
    expect(rich().querySelector('a[href="snomed:456"]')).not.toBeNull();
    expect(rich().querySelector('em')).toHaveTextContent('important');
    expect(screen.getByRole('button', { name: /save to github/i })).toBeDisabled();
    expect(githubActions.saveMarkdownFile).not.toHaveBeenCalled();

    fireEvent.change(screen.getByLabelText('Compare with'), { target: { value: 'reviewed' } });
    expect(await screen.findByText('Reviewed 2026-12-10')).toBeVisible();
    expect(screen.getByText('No changes in the rich-text body.')).toBeVisible();
    expect(rich().querySelector('.article-diff-removed, .article-diff-added')).toBeNull();

    fireEvent.click(screen.getByRole('button', { name: 'Show changes' }));
    expect(rich().querySelector('.article-diff-removed, .article-diff-added')).toBeNull();
    expect(rich()).toHaveAttribute('contenteditable', 'true');
    fireEvent.click(screen.getByRole('button', { name: /save to github/i }));
    await screen.findByRole('button', { name: 'Saved!' });
    expect(parseArticleDocument(jest.mocked(githubActions.saveMarkdownFile).mock.calls[0][1]).content).toBe(edited);
    fireEvent.click(screen.getByRole('button', { name: 'Show changes' }));
    expect(await screen.findByText('Added or changed')).toBeVisible();
    expect(screen.getByLabelText('Compare with')).toHaveValue('published');
    fireEvent.change(screen.getByLabelText('Compare with'), { target: { value: 'reviewed' } });
    expect(await screen.findByText('Reviewed 2026-12-10')).toBeVisible();
    expect(githubActions.loadArticleComparison).toHaveBeenCalledTimes(2);
    expect(githubActions.loadArticleComparison).toHaveBeenNthCalledWith(1, 'editorial/test.md', 'published');
    expect(githubActions.loadArticleComparison).toHaveBeenNthCalledWith(2, 'editorial/test.md', 'reviewed');
  });

  it('preserves distant unchanged sections and displays changes to tables and citations', async () => {
    const unchanged = 'Unchanged clinical information. '.repeat(150).trim();
    const body = ['# Before', unchanged, '| Test | Result |', '| --- | --- |', '| A | Negative |', '', 'Evidence [@old].', '', 'Removed paragraph.'].join('\n\n').replace(/\|\n\n\|/g, '|\n|');
    const edited = body.replace('# Before', '## After').replace('Negative', 'Positive').replace('[@old]', '[@new]').replace('\n\nRemoved paragraph.', '');
    const source = stringifyArticleDocument(body, {
      title: 'Draft', review_status: 'drafting',
      references: [{ id: 'old', text: 'Old source' }, { id: 'new', text: 'New source' }],
    });
    jest.mocked(githubActions.loadArticleComparison).mockResolvedValue({ success: true, comparison: { body } });
    const { container } = render(<Editor initialContent={source} initialSha="saved-sha" initialIsStaged filePath="editorial/test.md" isEditor currentUser={mockCurrentUser} />);
    fireEvent.click(screen.getByRole('button', { name: 'Markdown' }));
    const view = EditorView.findFromDOM(screen.getByLabelText('Article Markdown'))!;
    act(() => view.dispatch({ changes: { from: 0, to: view.state.doc.length, insert: edited } }));
    fireEvent.click(screen.getByRole('button', { name: 'Markdown' }));
    const dom = container.querySelector('.ProseMirror') as HTMLElement & { editor: TiptapEditor };
    const doc = dom.editor.state.doc;
    fireEvent.click(screen.getByRole('button', { name: 'Show changes' }));
    await screen.findByText('Added or changed');
    expect(dom.querySelector('h2')).toHaveTextContent('After');
    expect(dom.querySelector('table .article-diff-added')).toHaveTextContent('Positive');
    expect(dom.querySelector('[data-citation-ids="new"]')).toHaveClass('article-diff-added');
    expect(Array.from(dom.querySelectorAll('.article-diff-removed')).map(node => node.textContent).join(' ')).toContain('Removed paragraph.');
    const unchangedParagraph = Array.from(dom.querySelectorAll('p')).find(node => node.textContent === unchanged);
    expect(unchangedParagraph).toBeDefined();
    expect(unchangedParagraph!.querySelector('.article-diff-added, .article-diff-removed')).toBeNull();
    expect(unchangedParagraph).not.toHaveClass('article-diff-added');
    act(() => { dom.editor.commands.insertContent('Unwanted edit'); });
    expect(dom.editor.state.doc.eq(doc)).toBe(true);
    fireEvent.click(screen.getByRole('button', { name: 'Show changes' }));
    expect(dom.editor.state.doc.eq(doc)).toBe(true);
  });

  it('reports absent publication and review baselines without substituting the saved draft', async () => {
    jest.mocked(githubActions.loadArticleComparison).mockResolvedValue({ success: true, comparison: null });
    render(<Editor initialContent={sampleMarkdown} initialSha="saved-sha" initialIsStaged filePath="editorial/test.md" isEditor currentUser={mockCurrentUser} />);
    fireEvent.click(screen.getByRole('button', { name: 'Show changes' }));
    expect(await screen.findByText('This article has no published revision.')).toBeVisible();
    fireEvent.change(screen.getByLabelText('Compare with'), { target: { value: 'reviewed' } });
    expect(await screen.findByText('This article has no recorded review.')).toBeVisible();
    expect(screen.queryByText('No changes in the rich-text body.')).not.toBeInTheDocument();
    fireEvent.change(screen.getByLabelText('Compare with'), { target: { value: 'published' } });
    expect(await screen.findByText('This article has no published revision.')).toBeVisible();
    expect(githubActions.loadArticleComparison).toHaveBeenCalledTimes(1);
  });

  it('reuses the loaded published body when opening an unstaged revision', async () => {
    render(<Editor initialContent={sampleMarkdown} initialSha="published-sha" filePath="editorial/test.md" isEditor currentUser={mockCurrentUser} />);
    fireEvent.click(screen.getByRole('button', { name: 'Show changes' }));
    expect(await screen.findByText('No changes in the rich-text body.')).toBeVisible();
    expect(githubActions.loadArticleComparison).not.toHaveBeenCalled();
  });

  it('does not refetch a pending comparison when the toggle is reopened', async () => {
    let resolve!: (result: Awaited<ReturnType<typeof githubActions.loadArticleComparison>>) => void;
    jest.mocked(githubActions.loadArticleComparison).mockReturnValueOnce(new Promise(result => { resolve = result; }));
    render(<Editor initialContent={sampleMarkdown} initialSha="saved-sha" initialIsStaged filePath="editorial/test.md" isEditor currentUser={mockCurrentUser} />);
    const toggle = screen.getByRole('button', { name: 'Show changes' });
    fireEvent.click(toggle);
    fireEvent.click(toggle);
    fireEvent.click(toggle);
    expect(githubActions.loadArticleComparison).toHaveBeenCalledTimes(1);
    await act(async () => resolve({ success: true, comparison: null }));
    expect(await screen.findByText('This article has no published revision.')).toBeVisible();
  });

  it('keeps edited Markdown open and explains how to verify an interrupted save', async () => {
    jest.mocked(githubActions.saveMarkdownFile).mockRejectedValueOnce(new Error('opaque transport error'));
    render(<Editor initialContent={sampleMarkdown} filePath="editorial/test.md" isEditor currentUser={mockCurrentUser} />);
    fireEvent.click(screen.getByRole('button', { name: 'Markdown' }));
    const view = EditorView.findFromDOM(screen.getByLabelText('Article Markdown'))!;
    act(() => view.dispatch({ changes: { from: view.state.doc.length, insert: '\nUnsaved addition.\n' } }));
    fireEvent.click(screen.getByRole('button', { name: /save to github/i }));

    expect(await screen.findByRole('alert')).toHaveTextContent('verify the saved revision in another tab');
    expect(view.state.doc.toString()).toContain('Unsaved addition.');
    expect(localStorage.length).toBe(1);
    fireEvent.click(screen.getByRole('button', { name: /save to github/i }));
    expect(await screen.findByRole('button', { name: 'Saved!' })).toBeVisible();
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
    expect(localStorage.length).toBe(0);
  });

  it('stops showing Saved and backs up new edits against the confirmed revision', async () => {
    render(<Editor initialContent={sampleMarkdown} initialSha="original" filePath="editorial/test.md" isEditor currentUser={mockCurrentUser} />);
    fireEvent.click(screen.getByRole('button', { name: 'Markdown' }));
    const view = EditorView.findFromDOM(screen.getByLabelText('Article Markdown'))!;
    act(() => view.dispatch({ changes: { from: view.state.doc.length, insert: 'First edit.' } }));
    fireEvent.click(screen.getByRole('button', { name: /save to github/i }));
    expect(await screen.findByRole('button', { name: 'Saved!' })).toBeVisible();
    act(() => view.dispatch({ changes: { from: view.state.doc.length, insert: 'Second edit.' } }));
    expect(screen.getByRole('button', { name: /save to github/i })).toBeEnabled();
    expect(JSON.parse(localStorage.getItem(localStorage.key(0)!)!)).toMatchObject({
      baseSha: 'saved-sha', body: expect.stringContaining('Second edit.'),
    });
  });

  it('explains a save request that exceeds the Server Action size limit', async () => {
    const source = stringifyArticleDocument('# Draft\n', {
      review_status: 'drafting',
      abstract: 'ก'.repeat(350_000),
    });
    render(<Editor initialContent={source} filePath="editorial/test.md" isEditor currentUser={mockCurrentUser} />);
    fireEvent.click(screen.getByRole('button', { name: /save to github/i }));

    expect(await screen.findByRole('alert')).toHaveTextContent('This article is too large to save in Studio.');
    expect(githubActions.saveMarkdownFile).not.toHaveBeenCalled();
  });

  it('restores Markdown and article metadata from this browser and clears the backup after save', async () => {
    const props = { initialContent: sampleMarkdown, initialSha: 'original', filePath: 'editorial/test.md', isEditor: true, currentUser: mockCurrentUser };
    const first = render(<Editor {...props} />);
    fireEvent.click(screen.getByRole('button', { name: 'Metadata' }));
    fireEvent.change(screen.getByLabelText('Title'), { target: { value: 'Recovered title' } });
    fireEvent.click(screen.getByRole('button', { name: 'Markdown' }));
    const view = EditorView.findFromDOM(screen.getByLabelText('Article Markdown'))!;
    act(() => view.dispatch({ changes: { from: view.state.doc.length, insert: '\nRecover this edit.\n' } }));
    first.unmount();

    const second = render(<Editor {...props} />);
    const dialog = await screen.findByRole('dialog', { name: 'Recover unsaved edits' });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Keep editing' }));
    expect(screen.queryByRole('dialog', { name: 'Recover unsaved edits' })).not.toBeInTheDocument();
    expect(localStorage.length).toBe(1);
    fireEvent.click(screen.getByRole('button', { name: 'Browser drafts' }));
    fireEvent.click(within(screen.getByRole('dialog', { name: 'Recover unsaved edits' })).getByRole('button', { name: 'Restore browser draft' }));
    expect(screen.getByText('Recover this edit.')).toBeVisible();
    fireEvent.click(screen.getByRole('button', { name: 'Metadata' }));
    expect(screen.getByLabelText('Title')).toHaveValue('Recovered title');
    expect(screen.getByLabelText('Article heading')).toHaveValue('Recovered title');
    fireEvent.click(screen.getByRole('button', { name: /save to github/i }));
    expect(await screen.findByRole('button', { name: 'Saved!' })).toBeVisible();
    expect(githubActions.saveMarkdownFile).toHaveBeenCalledWith(props.filePath, expect.stringContaining('Recovered title'), expect.any(String), 'original', undefined);
    second.unmount();

    render(<Editor {...props} />);
    expect(screen.queryByRole('button', { name: 'Browser drafts' })).not.toBeInTheDocument();
  });

  it('scopes cached copies to the account and article and keeps stale copies available for manual recovery', async () => {
    const props = { initialContent: sampleMarkdown, initialSha: 'original', filePath: 'editorial/test.md', isEditor: true, currentUser: mockCurrentUser };
    const first = render(<Editor {...props} />);
    fireEvent.click(screen.getByRole('button', { name: 'Markdown' }));
    const view = EditorView.findFromDOM(screen.getByLabelText('Article Markdown'))!;
    act(() => view.dispatch({ changes: { from: view.state.doc.length, insert: '\nOlder unsaved edit.\n' } }));
    first.unmount();

    const otherAccount = render(<Editor {...props} currentUser={{ ...mockCurrentUser, id: 'user_other' }} />);
    expect(screen.queryByRole('button', { name: 'Browser drafts' })).not.toBeInTheDocument();
    otherAccount.unmount();
    const otherArticle = render(<Editor {...props} filePath="editorial/other.md" />);
    expect(screen.queryByRole('button', { name: 'Browser drafts' })).not.toBeInTheDocument();
    otherArticle.unmount();

    render(<Editor {...props} initialSha="new-revision" />);
    expect(screen.getByRole('dialog', { name: 'Recover unsaved edits' })).toBeVisible();
    expect(screen.queryByRole('button', { name: 'Restore browser draft' })).not.toBeInTheDocument();
    expect(screen.getByText(/GitHub has changed since this copy/)).toBeVisible();
    fireEvent.click(screen.getByText('View or copy Markdown'));
    expect((screen.getByLabelText('Browser draft Markdown') as HTMLTextAreaElement).value).toContain('Older unsaved edit.');
    fireEvent.click(screen.getByRole('button', { name: 'Delete browser copy' }));
    expect(screen.queryByRole('dialog', { name: 'Recover unsaved edits' })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Browser drafts' })).not.toBeInTheDocument();
  });

  it('prompts for recovery after a refresh when the only edit is a submitted reply', async () => {
    const props = { initialContent: sampleMarkdown, initialSha: 'original', filePath: 'editorial/test.md', isEditor: true, currentUser: mockCurrentUser };
    const first = render(<Editor {...props} />);
    fireEvent.click(screen.getByRole('button', { name: /^Comments\b/i }));
    fireEvent.click(screen.getByRole('button', { name: /reply\.\.\./i }));
    fireEvent.change(screen.getByPlaceholderText(/reply to this thread/i), { target: { value: 'Reply to recover' } });
    fireEvent.click(screen.getByRole('button', { name: /^reply$/i }));
    first.unmount();

    render(<Editor {...props} />);
    const dialog = await screen.findByRole('dialog', { name: 'Recover unsaved edits' });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Restore browser draft' }));
    fireEvent.click(screen.getByRole('button', { name: /^Comments\b/i }));
    expect(screen.getByText('Reply to recover')).toBeVisible();
  });

  it.each(['', '\n'])('edits and saves exact Markdown without exposing article metadata, containers or the separator %j', async separator => {
    const body = '# Heading\n\nA **bold** claim [@ref-2026].\n\n<!-- Keep this comment. -->\n';
    const source = stringifyArticleDocument(separator + body, {
      title: 'Draft', review_status: 'drafting', references: [{ id: 'ref-2026', text: 'Reference text' }], snomed_links: { hypertension: '38341003' },
    });
    render(<Editor initialContent={source} filePath="editorial/test.md" isEditor currentUser={mockCurrentUser} />);
    const toggle = screen.getByRole('button', { name: 'Markdown' });
    fireEvent.click(toggle);
    expect(toggle).toHaveAttribute('aria-pressed', 'true');
    expect(screen.queryByRole('complementary', { name: 'Article details' })).not.toBeInTheDocument();
    const raw = screen.getByLabelText('Article Markdown');
    const view = EditorView.findFromDOM(raw)!;
    expect(view.state.doc.toString()).toBe(body);
    expect(localStorage.length).toBe(0);
    expect(raw.querySelector('.cm-line span')).not.toBeNull();
    const edited = body.replace('A **bold** claim', 'An **updated** [drug](snomed:387005008) claim');
    act(() => view.dispatch({ changes: { from: 0, to: view.state.doc.length, insert: edited } }));
    fireEvent.click(toggle);
    expect(toggle).toHaveAttribute('aria-pressed', 'false');
    expect(screen.getByText('updated')).toBeVisible();
    fireEvent.click(screen.getByRole('button', { name: 'Metadata' }));
    fireEvent.click(screen.getByText('Medical term links (2)'));
    expect(screen.getByText('387005008')).toBeInTheDocument();
    const mappings = screen.getByText('Medical term links (2)').parentElement!;
    expect(Array.from(mappings.querySelectorAll('dt'), term => term.textContent)).toEqual(['drug', 'hypertension']);
    expect(mappings.querySelectorAll('dl')).toHaveLength(1);
    fireEvent.click(toggle);
    expect(EditorView.findFromDOM(screen.getByLabelText('Article Markdown'))!.state.doc.toString()).toBe(edited);
    fireEvent.click(screen.getByRole('button', { name: /save to github/i }));
    await waitFor(() => expect(githubActions.saveMarkdownFile).toHaveBeenCalledTimes(1));
    const saved = parseArticleDocument(jest.mocked(githubActions.saveMarkdownFile).mock.calls[0][1]);
    expect(saved.content).toBe(separator + edited);
    expect(EditorView.findFromDOM(screen.getByLabelText('Article Markdown'))!.state.doc.toString()).toBe(edited);
    expect(saved.data.references).toEqual([{ id: 'ref-2026', text: 'Reference text' }]);
    expect(saved.data.snomed_links).toEqual({ hypertension: '38341003' });
    expect(saved.data.title).toBe('Draft');
  });

  it('validates citations in the raw source and respects read-only roles', async () => {
    const { unmount } = render(<Editor initialContent={sampleMarkdown} filePath="editorial/test.md" isEditor currentUser={mockCurrentUser} />);
    fireEvent.click(screen.getByRole('button', { name: 'Markdown' }));
    const view = EditorView.findFromDOM(screen.getByLabelText('Article Markdown'))!;
    act(() => view.dispatch({ changes: { from: view.state.doc.length, insert: '\nMissing [@unknown].\n' } }));
    fireEvent.click(screen.getByRole('button', { name: /save to github/i }));
    expect(await screen.findByRole('alert')).toHaveTextContent('Missing reference: unknown.');
    expect(githubActions.saveMarkdownFile).not.toHaveBeenCalled();
    unmount();

    render(<Editor initialContent={sampleMarkdown} filePath="editorial/test.md" isStudentReviewer currentUser="user_student" />);
    fireEvent.click(screen.getByRole('button', { name: 'Markdown' }));
    const raw = screen.getByLabelText('Article Markdown');
    expect(raw).toHaveAttribute('contenteditable', 'false');
    expect(EditorView.findFromDOM(raw)!.state.facet(EditorState.readOnly)).toBe(true);
  });

  it('opens details as a narrow-screen overlay and retains panel input across collapse', async () => {
    const original = window.matchMedia;
    let narrow = true;
    const listeners = new Set<() => void>();
    window.matchMedia = jest.fn(() => ({
      get matches() { return narrow; },
      addEventListener: (_event: string, listener: () => void) => listeners.add(listener),
      removeEventListener: (_event: string, listener: () => void) => listeners.delete(listener),
    } as unknown as MediaQueryList));

    try {
      render(<Editor initialContent={sampleMarkdown} filePath="editorial/hypertension.md" isEditor currentUser={mockCurrentUser} />);
      const expand = await screen.findByRole('button', { name: 'Expand article details' });
      expect(expand).toHaveAttribute('aria-expanded', 'false');
      expect(screen.queryByRole('complementary', { name: 'Article details' })).not.toBeInTheDocument();

      fireEvent.click(expand);
      const panel = screen.getByRole('complementary', { name: 'Article details' });
      expect(screen.getByRole('button', { name: 'Dismiss article details' })).toBeInTheDocument();
      expect(panel.previousElementSibling?.previousElementSibling).toHaveAttribute('inert');
      const metadata = screen.getByRole('button', { name: 'Metadata' });
      const comments = screen.getByRole('button', { name: /Comments/ });
      expect(metadata).toHaveAttribute('aria-pressed', 'true');
      expect(metadata.nextElementSibling).toBe(comments);
      fireEvent.click(comments);
      const search = screen.getByPlaceholderText('Search comments or authors...');
      fireEvent.change(search, { target: { value: 'renal' } });
      fireEvent.keyDown(panel, { key: 'Escape' });
      expect(panel).not.toBeVisible();
      expect(screen.queryByRole('button', { name: 'Dismiss article details' })).not.toBeInTheDocument();
      fireEvent.click(expand);
      expect(search).toHaveValue('renal');

      fireEvent.click(screen.getByRole('button', { name: 'Metadata' }));
      fireEvent.click(screen.getByRole('button', { name: 'Close article details' }));
      fireEvent.click(expand);
      expect(screen.getByRole('button', { name: 'Metadata' })).toHaveAttribute('aria-pressed', 'true');
      fireEvent.click(screen.getByRole('button', { name: 'Dismiss article details' }));

      act(() => { narrow = false; listeners.forEach(listener => listener()); });
      expect(panel).toBeVisible();
      expect(screen.queryByRole('button', { name: 'Dismiss article details' })).not.toBeInTheDocument();
      act(() => { narrow = true; listeners.forEach(listener => listener()); });
      expect(panel).not.toBeVisible();
    } finally {
      window.matchMedia = original;
    }
  });

  it('warns when another active author has permission to edit', () => {
    render(
      <Editor
        initialContent={sampleMarkdown}
        filePath="guidelines/hypertension.md"
        isEditor={true}
        currentUser={mockCurrentUser}
        showActiveAuthorWarning={true}
      />
    );

    expect(screen.getByRole('alert')).toHaveTextContent(
      'Dr Somchai is currently the active author',
    );
  });

  it('does not warn when the active author lacks permission to edit', () => {
    render(
      <Editor
        initialContent={sampleMarkdown}
        filePath="guidelines/hypertension.md"
        isEditor={true}
        currentUser={mockCurrentUser}
        showActiveAuthorWarning={false}
      />
    );

    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
  });

  it('opens sections beside the divisions and saves each selected path as one badge', async () => {
    const existing = sampleMarkdown.replace('review_status: drafting', 'review_status: drafting\neditorial_section: Bacteria');
    render(<Editor initialContent={existing} filePath="editorial/hypertension.md"
      isEditor currentUser={mockCurrentUser} />);
    fireEvent.click(await screen.findByRole('button', { name: 'Metadata' }));
    const trigger = screen.getByRole('combobox', { name: 'Specialties' });
    fireEvent.click(trigger);
    const divisions = screen.getByRole('group', { name: 'Editorial divisions' });
    const science = within(divisions).getByRole('button', { name: 'Medical Science' });
    fireEvent.keyDown(science, { key: 'ArrowRight' });
    const sections = screen.getByRole('group', { name: 'Medical Science sections' });
    const divisionOnly = within(sections).getByRole('button', { name: 'Medical Science' });
    const separator = within(sections).getByRole('separator');
    expect(divisionOnly).toHaveFocus();
    expect(sections.firstElementChild).toBe(divisionOnly);
    expect(divisionOnly.nextElementSibling).toBe(separator);
    expect(separator.nextElementSibling).toBe(within(sections).getByRole('button', { name: 'Anatomy' }));
    fireEvent.keyDown(divisionOnly, { key: 'ArrowLeft' });
    expect(science).toHaveFocus();
    const microbiology = within(sections).getByRole('button', { name: 'Microbiology' });
    fireEvent.click(microbiology);
    expect(trigger).toHaveFocus();
    expect(screen.queryByRole('dialog', { name: 'Choose a specialty' })).not.toBeInTheDocument();
    expect(screen.getByText('Medical Science / Microbiology')).toBeInTheDocument();
    expect(screen.queryByText('Medical Science', { exact: true })).not.toBeInTheDocument();

    fireEvent.click(trigger);
    fireEvent.click(screen.getByRole('button', { name: 'Medical Science' }));
    fireEvent.click(screen.getByRole('button', { name: 'Anatomy' }));
    fireEvent.click(screen.getByRole('button', { name: 'Remove Medical Science / Anatomy' }));
    expect(screen.getByText('Medical Science / Microbiology')).toBeInTheDocument();

    fireEvent.click(trigger);
    fireEvent.click(screen.getByRole('button', { name: 'Orthopedics' }));
    fireEvent.click(screen.getByRole('button', { name: 'Spine' }));
    fireEvent.click(screen.getByRole('button', { name: 'Remove Orthopedics / Spine' }));
    expect(screen.queryByText('Orthopedics / Spine')).not.toBeInTheDocument();
    expect(screen.queryByText('Orthopedics', { exact: true })).not.toBeInTheDocument();

    fireEvent.click(trigger);
    fireEvent.click(screen.getByRole('button', { name: 'Surgery' }));
    fireEvent.click(within(screen.getByRole('group', { name: 'Surgery sections' })).getByRole('button', { name: 'Surgery' }));
    fireEvent.click(trigger);
    fireEvent.keyDown(screen.getByRole('button', { name: 'Medicine' }), { key: 'Escape' });
    expect(trigger).toHaveFocus();
    expect(trigger).toHaveAttribute('aria-expanded', 'false');
    fireEvent.click(trigger);
    fireEvent.pointerDown(screen.getByPlaceholderText('Article title'));
    expect(trigger).toHaveAttribute('aria-expanded', 'false');

    fireEvent.click(screen.getByRole('button', { name: /save to github/i }));
    await waitFor(() => expect(githubActions.saveMarkdownFile).toHaveBeenCalled());
    const saved = jest.mocked(githubActions.saveMarkdownFile).mock.calls[0][1];
    expect(saved).toContain('editorial_division:\n  - Medical Science\n  - Surgery');
    expect(saved).toContain('editorial_section:\n  - Bacteria\n  - Medical Science / Microbiology');
  });

  it('filters folders as the user types division names, section names, or a full path', async () => {
    render(<Editor initialContent={sampleMarkdown} filePath="editorial/hypertension.md"
      isEditor currentUser={mockCurrentUser} />);
    fireEvent.click(await screen.findByRole('button', { name: 'Metadata' }));
    const search = screen.getByRole('combobox', { name: 'Specialties' });
    expect(screen.getAllByLabelText('Specialties')).toEqual([search]);
    act(() => search.focus());

    fireEvent.change(search, { target: { value: 'cardioLOGY' } });
    const divisions = () => within(screen.getByRole('group', { name: 'Editorial divisions' }));
    expect(divisions().getAllByRole('button').map(button => button.textContent)).toEqual(['Medicine', 'Pediatrics']);
    expect(screen.queryByRole('group', { name: 'Medicine sections' })).not.toBeInTheDocument();

    fireEvent.change(search, { target: { value: 'pediatrics / cardio' } });
    const sections = within(screen.getByRole('group', { name: 'Pediatrics sections' }));
    expect(sections.getAllByRole('button').map(button => button.textContent)).toEqual(['Cardiology']);
    expect(search).toHaveFocus();
    fireEvent.keyDown(search, { key: 'ArrowDown' });
    const cardiology = sections.getByRole('button', { name: 'Cardiology' });
    expect(cardiology).toHaveFocus();
    fireEvent.click(cardiology);
    expect(screen.getByText('Pediatrics / Cardiology')).toBeInTheDocument();
    expect(search).toHaveValue('');
    expect(search).toHaveFocus();

    fireEvent.change(search, { target: { value: 'unknown folder' } });
    expect(within(screen.getByRole('dialog', { name: 'Choose a specialty' })).getByRole('status')).toHaveTextContent('No matching specialties');
    fireEvent.keyDown(search, { key: 'Escape' });
    expect(search).toHaveValue('');
    expect(search).toHaveAttribute('aria-expanded', 'false');
  });

  it('resolves a comment and updates frontmatter when saved to GitHub', async () => {
    render(
      <Editor
        initialContent={sampleMarkdown}
        filePath="guidelines/hypertension.md"
        isEditor={true}
        currentUser={mockCurrentUser}
      />
    );

    fireEvent.click(screen.getByRole('button', { name: /Comments/ }));

    // Click resolve on the existing comment
    const resolveBtn = screen.getByTitle('Mark as resolved');
    fireEvent.click(resolveBtn);

    // Click Save to GitHub
    const saveBtn = screen.getByRole('button', { name: /save to github/i });
    fireEvent.click(saveBtn);

    await waitFor(() => {
      expect(githubActions.saveMarkdownFile).toHaveBeenCalledTimes(1);
    });

    const [savedPath, savedContent] = (githubActions.saveMarkdownFile as jest.Mock).mock.calls[0];
    expect(savedPath).toBe('guidelines/hypertension.md');
    // Verify comment status is marked as resolved in saved markdown frontmatter
    expect(savedContent).toContain('status: resolved');
    expect(savedContent).toContain('Sira Editor');
  });

  it('opens custom link dialog instead of browser prompt when clicking link toolbar button', async () => {
    const promptSpy = jest.spyOn(window, 'prompt');

    render(
      <Editor
        initialContent={sampleMarkdown}
        filePath="guidelines/hypertension.md"
        isEditor={true}
        currentUser={mockCurrentUser}
      />
    );

    const linkBtn = screen.getByTitle('Insert / Edit Link');
    fireEvent.click(linkBtn);

    // Verify window.prompt was NOT called
    expect(promptSpy).not.toHaveBeenCalled();

    // Verify custom LinkDialog modal is open
    expect(screen.getByRole('dialog', { name: /link/i })).toBeInTheDocument();
    expect(screen.getByRole('heading', { name: /insert link/i })).toBeInTheDocument();

    const input = screen.getByPlaceholderText(/https:\/\/example.com or snomed:38341003/i);
    expect(input).toBeInTheDocument();

    // Enter URL and save
    fireEvent.change(input, { target: { value: 'https://thaioml.org/protocol' } });
    const insertBtn = screen.getByRole('button', { name: /insert link/i });
    fireEvent.click(insertBtn);

    // Modal closes
    expect(screen.queryByRole('dialog', { name: /link/i })).not.toBeInTheDocument();

    promptSpy.mockRestore();
  });

  it('shows cumulative credits in contributor fields and lets editors undo new selections', async () => {
    const originalFetch = globalThis.fetch;
    globalThis.fetch = jest.fn().mockResolvedValue({
      ok: true,
      json: async () => [{ id: 'user_new', name: 'New Author', username: 'new' }],
    });
    try {
      const source = '---\ntitle: Draft\nreview_status: drafting\nauthors: [user_author]\neditors: [user_editor]\nreviewers: [user_reviewer]\ncontributor_names: {user_author: Saved Author, user_editor: Saved Editor, user_reviewer: Saved Reviewer}\n---\n\nClinical content.\n';
      render(<Editor initialContent={source} filePath="test.md" isEditor currentUser={mockCurrentUser} />);
      const authors = within(screen.getByRole('group', { name: 'Authors' }));
      expect(authors.getByText('Saved Author')).toBeInTheDocument();
      expect(authors.queryByRole('button', { name: 'Remove Saved Author' })).not.toBeInTheDocument();
      const editors = within(screen.getByRole('group', { name: 'Editors' }));
      expect(editors.getByText('Saved Editor')).toBeInTheDocument();
      const reviewers = within(screen.getByRole('group', { name: 'Reviewers (current saved revision)' }));
      expect(reviewers.getByText('Saved Reviewer')).toBeInTheDocument();
      expect(reviewers.queryByRole('textbox')).not.toBeInTheDocument();
      fireEvent.change(authors.getByRole('textbox'), { target: { value: 'New Author' } });
      fireEvent.click(await authors.findByText('New Author'));
      fireEvent.click(authors.getByRole('button', { name: 'Remove New Author' }));
      expect(authors.queryByText('New Author')).not.toBeInTheDocument();
      expect(authors.getByText('Saved Author')).toBeInTheDocument();
    } finally {
      globalThis.fetch = originalFetch;
    }
  });

  it('records a confirmed proxy review against the exact saved revision and displays server credits', async () => {
    const source = '---\ntitle: Review draft\nreview_status: in_review\nactive_author: user_sira\nauthors: [user_sira]\nassigned_reviewers: [user_professor]\nassigned_student_reviewers: [user_student]\ncontributor_names: {user_professor: Professor}\n---\n\nClinical content.\n';
    const canonical = source.replace('in_review', 'approved').replace('---\n\nClinical', 'reviewers: [user_professor]\nlast_medical_review: "2026-12-12"\nreview_history:\n  - reviewer: user_professor\n    kind: professional\n    revision: abc\n    reviewed_at: "2026-12-12T00:00:00Z"\n    recorded_by: user_sira\n---\n\nClinical');
    jest.mocked(githubActions.saveMarkdownFile).mockResolvedValueOnce({ success: true, content: canonical, sha: 'approved-sha' });
    render(<Editor initialContent={source} initialSha="draft-sha" initialIsStaged filePath="editorial/test.md" isEditor currentUser={mockCurrentUser} />);
    fireEvent.click(screen.getByRole('button', { name: 'Metadata' }));
    const record = screen.getByRole('button', { name: 'Record review' });
    expect(record).toBeDisabled();
    fireEvent.click(screen.getByRole('checkbox', { name: /received verbal or written confirmation from Professor/i }));
    expect(record).toBeEnabled();
    fireEvent.click(record);
    await waitFor(() => expect(githubActions.saveMarkdownFile).toHaveBeenCalledWith(
      'editorial/test.md', source, expect.any(String), 'draft-sha',
      { kind: 'professional', reviewer: 'user_professor', confirmed: true },
    ));
    await waitFor(() => expect(screen.getByText('Review history (1)')).toBeInTheDocument());
    expect(screen.getByDisplayValue('Approved')).toBeInTheDocument();
    expect(screen.getByText('2026-12-12')).toBeInTheDocument();
    expect(record).toBeDisabled();
  });

  it('lets an assigned student reviewer confirm their own review without enabling article editing', async () => {
    const source = '---\ntitle: Draft\nreview_status: in_review\nactive_author: user_sira\nauthors: [user_sira]\nassigned_reviewers: [user_professor]\nassigned_student_reviewers: [user_student]\ncontributor_names: {user_professor: Professor}\n---\n\nClinical content.\n';
    render(<Editor initialContent={source} initialSha="draft-sha" initialIsStaged filePath="editorial/test.md" isStudentReviewer currentUser="user_student" />);
    expect(screen.getByTitle('Bold (Ctrl+B)')).toBeDisabled();
    fireEvent.click(screen.getByRole('button', { name: 'Metadata' }));
    expect(screen.getByLabelText('Title')).toBeDisabled();
    expect(screen.getByLabelText('Review type')).toHaveValue('student');
    expect(screen.getByRole('option', { name: 'Approved' })).toBeDisabled();
    expect(screen.queryByRole('option', { name: 'Professor' })).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole('checkbox', { name: /I confirm that I have reviewed/i }));
    fireEvent.click(screen.getByRole('button', { name: 'Record review' }));
    await waitFor(() => expect(githubActions.saveMarkdownFile).toHaveBeenCalledWith(
      'editorial/test.md', source, expect.any(String), 'draft-sha',
      { kind: 'student', reviewer: 'user_student', confirmed: true },
    ));
  });

  it('lets an editor approve a saved article and then select Published without a reviewer', async () => {
    const source = '---\ntitle: Draft\nreview_status: in_review\nai_assistance: none\nactive_author: user_sira\nauthors: [user_sira]\n---\n\nClinical content.\n';
    render(<Editor initialContent={source} initialSha="draft-sha" initialIsStaged filePath="editorial/test.md" isEditor currentUser={mockCurrentUser} />);
    fireEvent.click(screen.getByRole('button', { name: 'Metadata' }));
    expect(screen.getByRole('option', { name: 'Approved' })).toBeEnabled();
    expect(screen.getByRole('option', { name: 'Published' })).toBeDisabled();
    fireEvent.change(screen.getByDisplayValue('In Review'), { target: { value: 'approved' } });
    fireEvent.click(screen.getByRole('button', { name: /save/i }));
    await waitFor(() => expect(screen.getByRole('option', { name: 'Published' })).toBeEnabled());
  });

  it('enables all stages for a senior editor with an assigned author', () => {
    const source = stringifyArticleDocument('Clinical content.\n', { title: 'Draft', review_status: 'pitch', active_author: 'user_sira', ai_assistance: 'none' });
    render(<Editor initialContent={source} filePath="editorial/test.md" isEditor canOverrideStage currentUser={mockCurrentUser} />);
    fireEvent.click(screen.getByRole('button', { name: 'Metadata' }));
    for (const name of ['Pitch', 'Accepted', 'Drafting', 'In Review', 'Approved', 'Published']) {
      expect(screen.getByRole('option', { name })).toBeEnabled();
    }
  });

  it('requires a saved revision before recording reviews', () => {
    const source = '---\ntitle: Draft\nreview_status: in_review\nactive_author: user_sira\nauthors: [user_sira]\nassigned_reviewers: [user_professor]\n---\n\nClinical content.\n';
    render(<Editor initialContent={source} initialSha="draft-sha" initialIsStaged filePath="editorial/test.md" isEditor currentUser={mockCurrentUser} />);
    fireEvent.click(screen.getByRole('button', { name: 'Metadata' }));
    fireEvent.change(screen.getByLabelText('Title'), { target: { value: 'Changed title' } });
    expect(screen.getByRole('button', { name: 'Record review' })).toBeDisabled();
    expect(screen.getByRole('checkbox', { name: /received verbal or written confirmation/i })).toBeDisabled();
    expect(githubActions.saveMarkdownFile).not.toHaveBeenCalled();
  });
});
