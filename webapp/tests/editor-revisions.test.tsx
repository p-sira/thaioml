import { chooseSelectOption } from './select-field-helpers';
import { authorMarkdown, mockCurrentUser } from './editor-fixtures';
import '@testing-library/jest-dom';
import { act, render, screen, fireEvent, waitFor, within } from '@testing-library/react';
import Editor from '@/components/cms/Editor';
import * as githubActions from '@/app/actions/github';
import { getSnomedSuggestion } from '@/app/actions/medical';
import { EditorView } from '@codemirror/view';
import { historyField, isolateHistory, undo as undoMarkdown, redo as redoMarkdown } from '@codemirror/commands';
import { closeHistory, redo, undo } from '@tiptap/pm/history';
import type { Editor as TiptapEditor } from '@tiptap/core';
import { parseArticleDocument, stringifyArticleDocument } from '@/lib/article-document';
import { prepareEditorialDocument } from '@/lib/editorial-review';
import { reloadEvent, reloadMessage } from '@/lib/studio-version';
import { mediaPath } from '@/lib/article-media';
import { formatImageAttribution } from '@/lib/image-attribution';

function openArticleActions() {
  fireEvent.click(screen.getByRole('button', { name: 'Article actions' }));
  return within(screen.getByRole('group', { name: 'Article actions' }));
}

function toggleComparison() {
  fireEvent.click(screen.queryByRole('button', { name: 'Exit comparison' }) ??
    openArticleActions().getByRole('button', { name: 'Show comparison' }));
}

const browserDraftKeys = () => Object.keys(localStorage).filter(key => key.startsWith('thaioml.studio.draft.'));

// These integration scenarios mount and interact with multiple rich-text editors.
jest.setTimeout(15_000);

describe('Editor revision and recovery', () => {
  beforeEach(() => sessionStorage.clear());
  it('compares replaced, removed and added images visually and opens the exact image credits', async () => {
    const image = (id: string) => mediaPath('test', id.repeat(64) + '.png');
    const figure = (id: string, alt: string, creator = 'Original artist') => `![${alt}](${image(id)} "${formatImageAttribution({ caption: `${alt} caption`, creator, source: 'Original work', license: 'Public domain', notes: '' })}")`;
    const body = ['## Replacement', figure('a', 'Original figure'), '## Removal', figure('b', 'Removed figure'), '## Addition', '## Unchanged', figure('c', 'Unchanged figure')].join('\n\n');
    const edited = ['## Replacement', figure('d', 'Revised figure', 'Revised artist'), '## Removal', '## Addition', figure('e', 'Added figure'), '## Unchanged', figure('c', 'Unchanged figure')].join('\n\n');
    const source = stringifyArticleDocument(edited, { title: 'Draft', review_status: 'drafting', active_author: mockCurrentUser.id });
    jest.mocked(githubActions.loadArticleComparison).mockResolvedValue({ success: true, comparison: { body, mediaRevision: 'publication/token' } });
    const { container } = render(<Editor initialContent={source} initialSha="saved-sha" initialMediaRevision="saved/token" initialIsStaged filePath="editorial/test.md" isEditor isAuthor currentUser={mockCurrentUser} />);
    const dom = container.querySelector('.ProseMirror') as HTMLElement & { editor: TiptapEditor };
    const working = dom.editor.state.doc;
    toggleComparison();
    const original = await screen.findByRole('button', { name: 'Enlarge original image and view credits: Original figure' });
    const pair = original.closest('.article-diff-image-pair')!;
    expect(pair).not.toBeNull();
    const revised = within(pair as HTMLElement).getByRole('button', { name: 'Enlarge revised image and view credits: Revised figure' });
    expect(original.querySelector('img')).toHaveAttribute('src', image('a') + '?revision=publication%2Ftoken');
    expect(revised.querySelector('img')).toHaveAttribute('src', image('d'));
    expect(pair.querySelector('.article-diff-image-removed')).toHaveTextContent('Creator: Original artist');
    expect(pair.querySelector('.article-diff-image-added')).toHaveTextContent('Creator: Revised artist');
    expect(screen.getByRole('button', { name: 'Enlarge removed image and view credits: Removed figure' }).querySelector('img')).toHaveAttribute('src', image('b') + '?revision=publication%2Ftoken');
    expect(screen.getByRole('button', { name: 'Enlarge added image and view credits: Added figure' }).querySelector('img')).toHaveAttribute('src', image('e'));
    expect(dom.querySelector('.editor-media-image[data-media-src="' + image('c') + '"]')).not.toHaveClass('article-diff-image-hidden');
    expect(dom.querySelector('.article-diff-removed')).toBeNull();

    fireEvent.click(original);
    let dialog = screen.getByRole('dialog', { name: 'Image details' });
    expect(within(dialog).getByRole('img', { name: 'Original figure' })).toHaveAttribute('src', image('a') + '?revision=publication%2Ftoken');
    expect(within(dialog).getByText('Original artist')).toBeVisible();
    fireEvent.click(within(dialog).getByRole('button', { name: 'Close dialog' }));
    fireEvent.click(revised);
    dialog = screen.getByRole('dialog', { name: 'Image details' });
    expect(within(dialog).getByText('Revised artist')).toBeVisible();
    fireEvent.click(within(dialog).getByRole('button', { name: 'Close dialog' }));

    chooseSelectOption(screen.getByLabelText('Compare version'), /^Last saved/);
    const historical = await screen.findByLabelText('Historical article comparison');
    await waitFor(() => expect(within(historical).getByRole('button', { name: 'Enlarge image and view credits: Unchanged figure' }).querySelector('img')).toHaveAttribute('src', image('c') + '?revision=saved%2Ftoken'));
    expect(within(historical).getByRole('button', { name: 'Enlarge revised image and view credits: Revised figure' }).querySelector('img')).toHaveAttribute('src', image('d') + '?revision=saved%2Ftoken');
    expect(dom.editor.state.doc.eq(working)).toBe(true);
    toggleComparison();
    expect(dom.querySelector('.article-diff-images, .article-diff-image-hidden')).toBeNull();
    expect(dom.editor.state.doc.eq(working)).toBe(true);
    expect(githubActions.saveMarkdownFile).not.toHaveBeenCalled();
  });

  it('shows attribution-only changes and does not substitute current bytes when historical media is unavailable', async () => {
    const src = mediaPath('test', 'f'.repeat(64) + '.png');
    const body = `![Figure](${src} "Old caption")`;
    const edited = `![Figure](${src}#size=large "New caption")`;
    jest.mocked(githubActions.loadArticleComparison).mockResolvedValue({ success: true, comparison: { body } });
    const source = stringifyArticleDocument(edited, { title: 'Draft', review_status: 'drafting', active_author: mockCurrentUser.id });
    const { container } = render(<Editor initialContent={source} initialSha="saved-sha" initialIsStaged filePath="editorial/test.md" isEditor isAuthor currentUser={mockCurrentUser} />);
    toggleComparison();
    await screen.findByText('Historical image unavailable');
    const pair = container.querySelector('.article-diff-image-pair')!;
    expect(pair.querySelector('.article-diff-image-removed')).toHaveTextContent('Old caption');
    expect(pair.querySelector('.article-diff-image-removed img')).toBeNull();
    expect(pair.querySelector('.article-diff-image-added')).toHaveTextContent('New caption');
    expect(pair.querySelector('.article-diff-image-added')).toHaveTextContent('Display size: large');
  });

  it('compares numbered published versions without changing the working article', async () => {
    const source = stringifyArticleDocument('Working treatment.\n', { title: 'Working title', review_status: 'drafting', active_author: mockCurrentUser.id });
    jest.mocked(githubActions.loadArticleComparison).mockResolvedValue({ success: true, comparison: { body: 'Current publication.', title: 'Published title' } });
    jest.mocked(githubActions.listArticleRevisions).mockResolvedValue({ success: true, history: {
      revisions: [{ version: 2, date: '2026-12-12' }, { version: 1, date: '2026-12-01' }], hasMore: false,
    } });
    jest.mocked(githubActions.loadArticleRevision).mockImplementation(async (_path, version) => ({
      success: true, comparison: version === 2 ? { body: 'Updated treatment.', title: 'Second title' } : { body: 'Original treatment.', title: 'First title' },
    }));
    const { container } = render(<Editor initialContent={source} initialSha="working-sha" initialIsStaged filePath="editorial/test.md" isEditor isAuthor currentUser={mockCurrentUser} />);
    fireEvent.click(screen.getByRole('button', { name: 'Markdown' }));
    const view = EditorView.findFromDOM(screen.getByLabelText('Article Markdown'))!;
    act(() => view.dispatch({ changes: { from: 0, to: view.state.doc.length, insert: 'Unsaved treatment.' } }));
    fireEvent.click(screen.getByRole('button', { name: 'Markdown' }));
    const live = container.querySelector('.ProseMirror') as HTMLElement & { editor: TiptapEditor };
    const working = live.editor.state.doc;
    toggleComparison();
    await screen.findByText('Added or changed');
    fireEvent.click(screen.getByRole('button', { name: 'Published versions' }));
    fireEvent.click(screen.getByLabelText('Compare with'));
    fireEvent.click(await screen.findByRole('option', { name: 'Version 1 · 2026-12-01' }));
    await waitFor(() => expect(live.querySelector('.article-diff-removed')).toHaveTextContent('Original'));
    chooseSelectOption(screen.getByLabelText('Compare version'), /^Version 2 ·/);
    const historical = await screen.findByLabelText('Historical article comparison');
    await waitFor(() => expect(historical.querySelector('.article-diff-added')).toHaveTextContent('Updated'));
    expect(historical.querySelector('.article-diff-removed')).toHaveTextContent('Original');
    expect(historical.querySelector('.ProseMirror')).toHaveAttribute('contenteditable', 'false');
    expect(screen.getByRole('heading', { level: 1 })).toHaveTextContent('First title Second title');
    expect(githubActions.listArticleRevisions).toHaveBeenCalledWith('editorial/test.md', 1);
    expect(githubActions.loadArticleRevision).toHaveBeenCalledTimes(2);
    expect(githubActions.loadArticleRevision).toHaveBeenNthCalledWith(1, 'editorial/test.md', 1);
    expect(githubActions.loadArticleRevision).toHaveBeenNthCalledWith(2, 'editorial/test.md', 2);
    expect(live.editor.state.doc.eq(working)).toBe(true);
    expect(screen.getByRole('button', { name: /save to github/i })).toBeDisabled();
    toggleComparison();
    expect(live.editor.state.doc.eq(working)).toBe(true);
    expect(live).toHaveTextContent('Unsaved treatment.');
    expect(live).toHaveAttribute('contenteditable', 'true');
    expect(githubActions.saveMarkdownFile).not.toHaveBeenCalled();
  });

  it('compares against the published body by default and can switch to the reviewed body', async () => {
    const body = '# Heading\n\nUse aspirin for treatment.\n\n[Drug](snomed:123) is **important**.\n';
    const edited = body.replace('aspirin', 'ibuprofen').replace('snomed:123', 'snomed:456').replace('**important**', '*important*');
    const source = stringifyArticleDocument(body, { title: 'Draft', review_status: 'drafting', active_author: mockCurrentUser.id, review_history: [
      { reviewer: 'user_prof', kind: 'professional', revision: 'a'.repeat(64), reviewed_at: '2026-12-10T12:00:00Z', recorded_by: 'user_prof' },
    ] });
    jest.mocked(githubActions.loadArticleComparison).mockImplementation(async (_path, base) => ({
      success: true, comparison: base === 'published' ? { body } : { body: edited, reviewedAt: '2026-12-10T12:00:00Z' },
    }));
    const { container } = render(<Editor initialContent={source} initialSha="saved-sha" initialIsStaged filePath="editorial/test.md" isEditor isAuthor currentUser={mockCurrentUser} />);
    const rich = () => container.querySelector('.ProseMirror')!;
    toggleComparison();
    expect(await screen.findByText('No changes in the rich-text body.')).toBeVisible();
    expect(screen.getByLabelText('Compare with')).toHaveTextContent('Last published');
    expect(rich()).toHaveAttribute('contenteditable', 'false');
    toggleComparison();
    expect(rich()).toHaveAttribute('contenteditable', 'true');

    fireEvent.click(screen.getByRole('button', { name: 'Markdown' }));
    const view = EditorView.findFromDOM(screen.getByLabelText('Article Markdown'))!;
    act(() => view.dispatch({ changes: { from: 0, to: view.state.doc.length, insert: edited } }));
    fireEvent.click(screen.getByRole('button', { name: 'Markdown' }));
    toggleComparison();
    expect(screen.getByRole('button', { name: 'Article actions' })).toHaveAttribute('aria-expanded', 'false');
    await screen.findByText('Added or changed');
    await waitFor(() => expect(Array.from(rich().querySelectorAll('.article-diff-removed'), node => node.textContent).join(' ')).toContain('aspirin'));
    const removed = Array.from(rich().querySelectorAll('.article-diff-removed'));
    expect(removed.some(node => node.getAttribute('title')?.includes('snomed:123'))).toBe(true);
    expect(Array.from(rich().querySelectorAll('.article-diff-added')).map(node => node.textContent).join(' ')).toContain('ibuprofen');
    expect(rich().querySelector('a[href="snomed:456"]')).not.toBeNull();
    expect(rich().querySelector('em')).toHaveTextContent('important');
    expect(screen.getByRole('button', { name: /save to github/i })).toBeDisabled();
    expect(githubActions.saveMarkdownFile).not.toHaveBeenCalled();

    chooseSelectOption(screen.getByLabelText('Compare with'), 'Last reviewed');
    expect(await screen.findByText('Reviewed 2026-12-10')).toBeVisible();
    expect(screen.getByText('No changes in the rich-text body.')).toBeVisible();
    expect(rich().querySelector('.article-diff-removed, .article-diff-added')).toBeNull();

    toggleComparison();
    expect(rich().querySelector('.article-diff-removed, .article-diff-added')).toBeNull();
    expect(rich()).toHaveAttribute('contenteditable', 'true');
    fireEvent.click(screen.getByRole('button', { name: /save to github/i }));
    await screen.findByRole('button', { name: 'Saved!' });
    expect(parseArticleDocument(jest.mocked(githubActions.saveMarkdownFile).mock.calls[0][1]).content).toBe(edited);
    toggleComparison();
    expect(await screen.findByText('Added or changed')).toBeVisible();
    expect(screen.getByLabelText('Compare with')).toHaveTextContent('Last published');
    chooseSelectOption(screen.getByLabelText('Compare with'), 'Last reviewed');
    expect(await screen.findByText('Reviewed 2026-12-10')).toBeVisible();
    expect(githubActions.loadArticleComparison).toHaveBeenCalledTimes(2);
    expect(githubActions.loadArticleComparison).toHaveBeenNthCalledWith(1, 'editorial/test.md', 'published');
    expect(githubActions.loadArticleComparison).toHaveBeenNthCalledWith(2, 'editorial/test.md', 'reviewed');
  });

  it('compares unsaved Markdown source and switches comparison views without changing the draft', async () => {
    const body = 'Use **aspirin**.\n\nUnchanged paragraph.\n';
    const edited = body.replace('**aspirin**', '*aspirin*');
    const source = stringifyArticleDocument(body, { title: 'Draft', review_status: 'drafting', active_author: mockCurrentUser.id });
    render(<Editor initialContent={source} initialSha="saved-sha" initialIsStaged filePath="editorial/test.md" isEditor isAuthor currentUser={mockCurrentUser} />);
    const markdown = screen.getByRole('button', { name: 'Markdown' });
    fireEvent.click(markdown);
    const view = EditorView.findFromDOM(screen.getByLabelText('Article Markdown'))!;
    act(() => view.dispatch({ changes: { from: 0, to: view.state.doc.length, insert: edited } }));
    const backup = localStorage.getItem(browserDraftKeys()[0]);

    toggleComparison();
    chooseSelectOption(screen.getByLabelText('Compare with'), /^Last saved/);
    const comparison = await screen.findByLabelText('Markdown comparison');
    const exit = screen.getByRole('button', { name: 'Exit comparison' });
    expect(exit).toBeVisible();
    expect(within(comparison).getByText('Use **aspirin**.')).toBeVisible();
    expect(within(comparison).getByText('Use *aspirin*.')).toBeVisible();
    expect(comparison.querySelector('.theme-highlight-rose')).toHaveTextContent('Use **aspirin**.');
    expect(comparison.querySelector('.theme-highlight-emerald')).toHaveTextContent('Use *aspirin*.');
    expect(screen.getByLabelText('Article Markdown')).not.toBeVisible();
    expect(screen.getByRole('button', { name: 'Save to GitHub' })).toBeDisabled();

    fireEvent.click(markdown);
    const rich = await screen.findByLabelText('Historical article comparison');
    await waitFor(() => expect(rich.querySelector('.article-diff-added')).toBeInTheDocument());
    expect(exit).toBeVisible();
    expect(screen.getByLabelText('Compare with')).toHaveTextContent('Last saved');
    fireEvent.click(markdown);
    expect(await screen.findByLabelText('Markdown comparison')).toBeVisible();
    chooseSelectOption(screen.getByLabelText('Compare version'), /^Last saved/);
    expect(await screen.findByText('No changes in the Markdown body.')).toBeVisible();
    fireEvent.click(exit);
    expect(exit).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Article actions' })).toHaveFocus();
    expect(screen.getByLabelText('Article Markdown')).toBeVisible();
    expect(EditorView.findFromDOM(screen.getByLabelText('Article Markdown'))).toBe(view);
    expect(view.state.doc.toString()).toBe(edited);
    expect(localStorage.getItem(browserDraftKeys()[0])).toBe(backup);
    expect(githubActions.saveMarkdownFile).not.toHaveBeenCalled();
  });

  it('shows a deleted list above an unchanged heading as a separate block', async () => {
    const removed = '- Clinical classification: [Bacteria](snomed:409822003); [Gram-negative bacillus](snomed:87172008).';
    const body = '## Identification\n\n- First observation.\n- Second observation.\n';
    const source = stringifyArticleDocument(body, { title: 'Acinetobacter baumannii', review_status: 'drafting' });
    jest.mocked(githubActions.loadArticleComparison).mockResolvedValue({ success: true, comparison: { body: `${removed}\n\n${body}` } });
    const { container } = render(<Editor initialContent={source} initialSha="saved-sha" initialIsStaged filePath="editorial/test.md" isEditor currentUser={mockCurrentUser} />);

    toggleComparison();
    await screen.findByText('Added or changed');
    const heading = screen.getByRole('heading', { level: 2, name: 'Identification' });
    expect(heading.previousElementSibling?.querySelector('del.article-diff-removed')).toHaveTextContent('Clinical classification: Bacteria; Gram-negative bacillus.');

    toggleComparison();
    expect(container.querySelector('.article-diff-removed')).toBeNull();
    expect(heading).toHaveTextContent(/^Identification$/);
  });

  it('preserves distant unchanged sections and displays changes to tables and citations', async () => {
    const unchanged = 'Unchanged clinical information. '.repeat(150).trim();
    const body = ['# Before', unchanged, '| Test | Result |', '| --- | --- |', '| A | Negative |', '', 'Evidence [@old].', '', 'Removed paragraph.'].join('\n\n').replace(/\|\n\n\|/g, '|\n|');
    const edited = body.replace('# Before', '## After').replace('Negative', 'Positive').replace('[@old]', '[@new]').replace('\n\nRemoved paragraph.', '');
    const source = stringifyArticleDocument(body, {
      title: 'Draft', review_status: 'drafting', active_author: mockCurrentUser.id,
      references: [{ id: 'old', text: 'Old source' }, { id: 'new', text: 'New source' }],
    });
    jest.mocked(githubActions.loadArticleComparison).mockResolvedValue({ success: true, comparison: { body } });
    const { container } = render(<Editor initialContent={source} initialSha="saved-sha" initialIsStaged filePath="editorial/test.md" isEditor isAuthor currentUser={mockCurrentUser} />);
    fireEvent.click(screen.getByRole('button', { name: 'Markdown' }));
    const view = EditorView.findFromDOM(screen.getByLabelText('Article Markdown'))!;
    act(() => view.dispatch({ changes: { from: 0, to: view.state.doc.length, insert: edited } }));
    fireEvent.click(screen.getByRole('button', { name: 'Markdown' }));
    const dom = container.querySelector('.ProseMirror') as HTMLElement & { editor: TiptapEditor };
    const doc = dom.editor.state.doc;
    toggleComparison();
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
    toggleComparison();
    expect(dom.editor.state.doc.eq(doc)).toBe(true);
  });

  it('reports absent publication and review baselines without substituting the saved draft', async () => {
    jest.mocked(githubActions.loadArticleComparison).mockResolvedValue({ success: true, comparison: null });
    render(<Editor initialContent={authorMarkdown} initialSha="saved-sha" initialIsStaged filePath="editorial/test.md" isEditor isAuthor currentUser={mockCurrentUser} />);
    toggleComparison();
    expect(await screen.findByText('This article has no published revision.')).toBeVisible();
    chooseSelectOption(screen.getByLabelText('Compare with'), 'Last reviewed');
    expect(await screen.findByText('This article has no recorded review.')).toBeVisible();
    expect(screen.queryByText('No changes in the rich-text body.')).not.toBeInTheDocument();
    chooseSelectOption(screen.getByLabelText('Compare with'), 'Last published');
    expect(await screen.findByText('This article has no published revision.')).toBeVisible();
    expect(githubActions.loadArticleComparison).toHaveBeenCalledTimes(1);
  });

  it('reuses the loaded published body when opening an unstaged revision', async () => {
    render(<Editor initialContent={authorMarkdown} initialSha="published-sha" initialIsStaged={false} filePath="editorial/test.md" isEditor isAuthor currentUser={mockCurrentUser} />);
    toggleComparison();
    expect(await screen.findByText('No changes in the rich-text body.')).toBeVisible();
    expect(githubActions.loadArticleComparison).not.toHaveBeenCalled();
  });

  it('compares unsaved edits with the last confirmed save and advances that baseline after saving', async () => {
    const source = stringifyArticleDocument('Original treatment.\n', { title: 'Draft', review_status: 'drafting', active_author: mockCurrentUser.id });
    const { container } = render(<Editor initialContent={source} initialSha="original" initialIsStaged filePath="editorial/test.md" isEditor isAuthor currentUser={mockCurrentUser} />);
    const editBody = (body: string) => {
      fireEvent.click(screen.getByRole('button', { name: 'Markdown' }));
      const view = EditorView.findFromDOM(screen.getByLabelText('Article Markdown'))!;
      act(() => view.dispatch({ changes: { from: 0, to: view.state.doc.length, insert: body } }));
      fireEvent.click(screen.getByRole('button', { name: 'Markdown' }));
    };
    const compareSaved = () => {
      toggleComparison();
      chooseSelectOption(screen.getByLabelText('Compare with'), /^Last saved/);
    };
    editBody('Updated treatment.\n');
    compareSaved();
    expect(container.querySelector('.article-diff-removed')).toHaveTextContent('Original');
    expect(container.querySelector('.article-diff-added')).toHaveTextContent('Updated');
    toggleComparison();
    fireEvent.click(screen.getByRole('button', { name: /save to github/i }));
    await screen.findByRole('button', { name: 'Saved!' });

    compareSaved();
    expect(screen.getByText('No changes in the rich-text body.')).toBeVisible();
    toggleComparison();
    editBody('New treatment.\n');
    compareSaved();
    expect(container.querySelector('.article-diff-removed')).toHaveTextContent('Updated');
    expect(container.querySelector('.article-diff-added')).toHaveTextContent('New');
    expect(jest.mocked(githubActions.loadArticleComparison).mock.calls.every(([, base]) => base === 'published')).toBe(true);
  });

  it('reports that a new article has no saved revision', () => {
    render(<Editor initialContent={authorMarkdown} filePath="editorial/test.md" isEditor isAuthor currentUser={mockCurrentUser} />);
    toggleComparison();
    chooseSelectOption(screen.getByLabelText('Compare with'), /^Last saved/);
    expect(screen.getByText('This article has no saved revision.')).toBeVisible();
    expect(githubActions.loadArticleComparison).not.toHaveBeenCalled();
  });

  it('does not refetch a pending comparison when the toggle is reopened', async () => {
    let resolve!: (result: Awaited<ReturnType<typeof githubActions.loadArticleComparison>>) => void;
    jest.mocked(githubActions.loadArticleComparison).mockReturnValueOnce(new Promise(result => { resolve = result; }));
    render(<Editor initialContent={authorMarkdown} initialSha="saved-sha" initialIsStaged filePath="editorial/test.md" isEditor isAuthor currentUser={mockCurrentUser} />);
    toggleComparison();
    toggleComparison();
    toggleComparison();
    expect(githubActions.loadArticleComparison).toHaveBeenCalledTimes(1);
    await act(async () => resolve({ success: true, comparison: null }));
    expect(await screen.findByText('This article has no published revision.')).toBeVisible();
  });

  it('keeps edited Markdown open and explains how to verify an interrupted save', async () => {
    jest.mocked(githubActions.saveMarkdownFile).mockRejectedValueOnce(new Error('opaque transport error'));
    render(<Editor initialContent={authorMarkdown} filePath="editorial/test.md" isEditor isAuthor currentUser={mockCurrentUser} />);
    const saveButton = screen.getByRole('button', { name: /save to github/i });
    expect(saveButton).toHaveClass('text-foreground-muted');
    fireEvent.click(screen.getByRole('button', { name: 'Markdown' }));
    const view = EditorView.findFromDOM(screen.getByLabelText('Article Markdown'))!;
    act(() => view.dispatch({ changes: { from: view.state.doc.length, insert: '\nUnsaved addition.\n' } }));
    expect(saveButton).toHaveClass('bg-foreground');
    fireEvent.click(saveButton);

    expect(await screen.findByRole('alert')).toHaveTextContent('Check whether your changes appear in another tab before retrying');
    expect(githubActions.confirmArticleSave).toHaveBeenCalledTimes(1);
    expect(view.state.doc.toString()).toContain('Unsaved addition.');
    expect(browserDraftKeys()).toHaveLength(1);
    expect(saveButton).toHaveClass('bg-foreground');
    fireEvent.click(saveButton);
    expect(await screen.findByRole('button', { name: 'Saved!' })).toHaveClass('bg-green-100', 'dark:bg-green-950');
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
    expect(browserDraftKeys()).toHaveLength(0);
    await waitFor(() => expect(saveButton).toHaveClass('text-foreground-muted'), { timeout: 4500 });
  });

  it.each(['transport failure', 'unconfirmed result'])('recognizes a committed save after a %s without writing again', async failure => {
    const save = jest.mocked(githubActions.saveMarkdownFile);
    if (failure === 'transport failure') save.mockRejectedValueOnce(new Error('Response lost'));
    else save.mockResolvedValueOnce({ success: false, code: 'unconfirmed', error: 'Save unconfirmed' });
    jest.mocked(githubActions.confirmArticleSave).mockImplementationOnce(async (_path, content) => ({ success: true, content, sha: 'confirmed-sha' }));
    render(<Editor initialContent={authorMarkdown} initialSha="original" initialIsStaged filePath="editorial/test.md" isEditor isAuthor currentUser={mockCurrentUser} />);
    fireEvent.click(screen.getByRole('button', { name: 'Markdown' }));
    const view = EditorView.findFromDOM(screen.getByLabelText('Article Markdown'))!;
    act(() => view.dispatch({ changes: { from: view.state.doc.length, insert: '\nSaved addition.\n' } }));
    fireEvent.click(screen.getByRole('button', { name: /save to github/i }));
    expect(await screen.findByRole('button', { name: 'Saved!' })).toBeVisible();
    expect(githubActions.confirmArticleSave).toHaveBeenCalledWith('editorial/test.md', save.mock.calls[0][1], 'original', undefined, undefined);
    expect(save).toHaveBeenCalledTimes(1);
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
    expect(browserDraftKeys()).toHaveLength(0);
    act(() => view.dispatch({ changes: { from: view.state.doc.length, insert: '\nNext edit.' } }));
    expect(JSON.parse(localStorage.getItem(browserDraftKeys()[0])!)).toMatchObject({ baseSha: 'confirmed-sha' });
  });

  it('requires confirmation before rejecting a saved revision and preserves it on conflict', async () => {
    const source = stringifyArticleDocument('Proposed content.\n', { title: 'Draft', review_status: 'in_review' });
    jest.mocked(githubActions.rejectArticleRevision).mockResolvedValueOnce({ success: false, code: 'article_changed', error: 'Article changed.' });
    render(<Editor initialContent={source} initialSha="draft-sha" initialPublishedSha="published-sha" initialIsStaged filePath="editorial/test.md" isEditor isAuthor currentUser={mockCurrentUser} />);
    fireEvent.click(screen.getByRole('button', { name: 'Metadata' }));
    fireEvent.click(screen.getByRole('button', { name: 'Reject revision' }));
    let dialog = screen.getByRole('alertdialog', { name: 'Reject revision?' });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Cancel' }));
    expect(githubActions.rejectArticleRevision).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole('button', { name: 'Reject revision' }));
    dialog = screen.getByRole('alertdialog', { name: 'Reject revision?' });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Reject revision' }));
    await screen.findByRole('button', { name: 'Review changes' });
    expect(githubActions.rejectArticleRevision).toHaveBeenCalledWith('editorial/test.md', 'draft-sha', 'published-sha');
    expect(screen.getByRole('button', { name: 'Reject revision' })).toBeDisabled();
  });

  it('keeps the original published revision across publish attempts and shows the latest publication on conflict', async () => {
    const source = stringifyArticleDocument('Original draft content.\n', { title: 'Draft', review_status: 'approved', active_author: 'user_sira', authors: ['user_sira'], ai_assistance: 'none' });
    jest.mocked(githubActions.moveMarkdownFile)
      .mockResolvedValueOnce({ success: false, code: 'busy', error: 'Studio is temporarily busy.' })
      .mockResolvedValueOnce({ success: false, code: 'publication_changed', error: 'Published article changed.' });
    jest.mocked(githubActions.loadArticleComparison).mockResolvedValueOnce({
      success: true, comparison: { body: 'Published correction.', title: 'Published title' },
    });
    render(<Editor initialContent={source} initialSha="draft-sha" initialPublishedSha="previous-publication" initialIsStaged filePath="editorial/test.md" isEditor isAuthor currentUser={mockCurrentUser} />);
    fireEvent.click(screen.getByRole('button', { name: 'Metadata' }));
    fireEvent.click(screen.getByRole('button', { name: 'Publish' }));
    fireEvent.click(screen.getByRole('button', { name: 'Confirm and publish' }));
    expect(await screen.findByText('Studio is temporarily busy.')).toBeVisible();
    fireEvent.click(screen.getByRole('button', { name: 'Publish' }));
    fireEvent.click(screen.getByRole('button', { name: 'Confirm and publish' }));
    fireEvent.click(await screen.findByRole('button', { name: 'Review changes' }));
    expect(screen.getByRole('alert')).toHaveTextContent('The published article has changed');
    expect(screen.getByLabelText('Compare with')).toHaveTextContent('Last published');
    expect(githubActions.loadArticleComparison).toHaveBeenCalledWith('editorial/test.md', 'published');
    expect(jest.mocked(githubActions.moveMarkdownFile).mock.calls.map(call => call.slice(4))).toEqual([
      ['draft-sha', 'previous-publication', { override: false, authorContribution: { weight: 0 } }],
      ['draft-sha', 'previous-publication', { override: false, authorContribution: { weight: 0 } }],
    ]);
    await waitFor(() => expect(screen.getByRole('heading', { level: 1 })).toHaveTextContent('Published title'));
  });

  it('reviews a conflicting save against the latest article without replacing the working Markdown or its baseline', async () => {
    const source = stringifyArticleDocument('Original treatment.\n', { title: 'Draft', review_status: 'drafting', active_author: mockCurrentUser.id });
    jest.mocked(githubActions.saveMarkdownFile).mockResolvedValueOnce({ success: false, code: 'article_changed', error: 'Article changed.' });
    jest.mocked(githubActions.loadArticleComparison).mockResolvedValueOnce({
      success: true, comparison: { body: 'Remote treatment.', title: 'Revised draft' },
    });
    render(<Editor initialContent={source} initialSha="original" initialIsStaged filePath="editorial/test.md" isEditor isAuthor currentUser={mockCurrentUser} />);
    fireEvent.click(screen.getByRole('button', { name: 'Markdown' }));
    const view = EditorView.findFromDOM(screen.getByLabelText('Article Markdown'))!;
    act(() => view.dispatch({ changes: { from: 0, to: view.state.doc.length, insert: 'Local treatment.' } }));
    fireEvent.click(screen.getByRole('button', { name: /save to github/i }));
    const review = await screen.findByRole('button', { name: 'Review changes' });
    expect(screen.getByRole('alert')).toHaveTextContent('Your edits are still open.');
    const backup = localStorage.getItem(browserDraftKeys()[0]);
    expect(JSON.parse(backup!)).toMatchObject({ baseSha: 'original', body: expect.stringContaining('Local treatment.') });
    fireEvent.click(review);
    expect(screen.getByLabelText('Compare version')).toHaveTextContent('Latest saved article');
    expect(screen.getByLabelText('Compare with')).toHaveTextContent('Last saved');
    const markdownComparison = await screen.findByLabelText('Markdown comparison');
    expect(markdownComparison.querySelector('.theme-highlight-emerald')).toHaveTextContent('Remote');
    expect(markdownComparison.querySelector('.theme-highlight-rose')).toHaveTextContent('Original');
    fireEvent.click(screen.getByRole('button', { name: 'Markdown' }));
    const comparison = await screen.findByLabelText('Historical article comparison');
    await waitFor(() => expect(comparison.querySelector('.article-diff-added')).toHaveTextContent('Remote'));
    expect(comparison.querySelector('.article-diff-removed')).toHaveTextContent('Original');
    expect(screen.getByRole('heading', { level: 1 })).toHaveTextContent('Draft Revised draft');
    expect(githubActions.loadArticleComparison).toHaveBeenCalledWith('editorial/test.md', 'latest');
    expect(screen.getByRole('button', { name: /save to github/i })).toBeDisabled();

    chooseSelectOption(screen.getByLabelText('Compare with'), 'Latest saved article');
    chooseSelectOption(screen.getByLabelText('Compare version'), 'Working article');
    await waitFor(() => expect(screen.getByLabelText('Historical article comparison').querySelector('.article-diff-added')).toHaveTextContent('Local'));
    expect(screen.getByLabelText('Historical article comparison').querySelector('.article-diff-removed')).toHaveTextContent('Remote');
    toggleComparison();
    expect(screen.getByLabelText('Article Markdown')).toBeVisible();
    expect(view.state.doc.toString()).toContain('Local treatment.');
    expect(localStorage.getItem(browserDraftKeys()[0])).toBe(backup);
    expect(githubActions.saveMarkdownFile).toHaveBeenCalledTimes(1);
    expect(screen.getByRole('button', { name: 'Review changes' })).toBeVisible();
    expect(screen.getByRole('button', { name: /save to github/i })).toBeDisabled();
  });

  it('shows visible save feedback and preserves edits when Studio is busy', async () => {
    let complete!: (result: Awaited<ReturnType<typeof githubActions.saveMarkdownFile>>) => void;
    jest.mocked(githubActions.saveMarkdownFile).mockReturnValueOnce(new Promise(resolve => { complete = resolve; }));
    render(<Editor initialContent={authorMarkdown} initialSha="original" filePath="editorial/test.md" isEditor isAuthor currentUser={mockCurrentUser} />);
    fireEvent.click(screen.getByRole('button', { name: 'Markdown' }));
    const view = EditorView.findFromDOM(screen.getByLabelText('Article Markdown'))!;
    act(() => view.dispatch({ changes: { from: view.state.doc.length, insert: '\nLocal edit.' } }));
    fireEvent.click(screen.getByRole('button', { name: /save to github/i }));
    expect(screen.getByRole('button', { name: 'Saving...' })).toBeDisabled();
    expect(screen.getByText('Saving...')).toBeVisible();
    act(() => view.dispatch({ changes: { from: view.state.doc.length, insert: '\nEdit while saving.' } }));
    await act(async () => complete({ success: false, code: 'busy', error: 'Studio is temporarily busy. Your edits are preserved. Please try again.' }));
    expect(screen.getByRole('alert')).toHaveTextContent('Studio is temporarily busy.');
    expect(screen.queryByRole('button', { name: 'Review changes' })).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: /save to github/i })).toBeEnabled();
    expect(view.state.doc.toString()).toContain('Local edit.');
    expect(view.state.doc.toString()).toContain('Edit while saving.');
    expect(JSON.parse(localStorage.getItem(browserDraftKeys()[0])!)).toMatchObject({ baseSha: 'original', body: expect.stringContaining('Edit while saving.') });
  });

  it.each(['rich text', 'Markdown'])('saves the clicked snapshot while keeping later %s and title edits', async mode => {
    const save = jest.mocked(githubActions.saveMarkdownFile);
    let complete!: (result: Awaited<ReturnType<typeof githubActions.saveMarkdownFile>>) => void;
    save.mockReturnValueOnce(new Promise(resolve => { complete = resolve; }));
    const { container } = render(<Editor initialContent={authorMarkdown} initialSha="original" filePath="editorial/test.md" isEditor isAuthor currentUser={mockCurrentUser} />);

    const richEditor = (container.querySelector('.ProseMirror') as HTMLElement & { editor: TiptapEditor }).editor;
    if (mode === 'Markdown') fireEvent.click(screen.getByRole('button', { name: 'Markdown' }));
    const view = mode === 'Markdown' ? EditorView.findFromDOM(screen.getByLabelText('Article Markdown'))! : null;
    function append(text: string) {
      act(() => {
        if (view) {
          view.dispatch({ changes: { from: view.state.doc.length, insert: text } });
        } else {
          richEditor.commands.insertContentAt(richEditor.state.doc.content.size, { type: 'paragraph', content: [{ type: 'text', text: text.trim() }] });
        }
      });
    }

    const title = screen.getByLabelText('Article heading');
    fireEvent.change(title, { target: { value: 'Title at save time' } });
    append('\nBody at save time.');
    fireEvent.click(screen.getByRole('button', { name: /save to github/i }));
    expect(screen.getByRole('button', { name: 'Saving...' })).toBeDisabled();
    expect(title).toBeEnabled();
    expect(view ? view.contentDOM : richEditor.view.dom).toHaveAttribute('contenteditable', 'true');

    fireEvent.change(title, { target: { value: 'Newer title' } });
    append('\nNewer body.');
    fireEvent.keyDown(window, { key: 's', ctrlKey: true });
    await waitFor(() => expect(save).toHaveBeenCalledTimes(1));
    const submitted = parseArticleDocument(save.mock.calls[0][1]);
    expect(submitted.data.title).toBe('Title at save time');
    expect(submitted.content).toContain('Body at save time.');
    expect(submitted.content).not.toContain('Newer body.');

    await act(async () => complete({
      success: true,
      sha: 'first-save',
      content: stringifyArticleDocument(submitted.content, {
        ...submitted.data,
        contributor_names: { [mockCurrentUser.id]: 'Canonical contributor' },
      }),
    }));

    expect(title).toHaveValue('Newer title');
    expect(view ? view.state.doc.toString() : richEditor.getText()).toContain('Newer body.');
    expect(browserDraftKeys()).toHaveLength(1);
    const draft = JSON.parse(localStorage.getItem(browserDraftKeys()[0])!);
    expect(draft).toMatchObject({ baseSha: 'first-save', body: expect.stringContaining('Newer body.') });
    expect(parseArticleDocument(draft.metadata).data).toMatchObject({
      title: 'Newer title',
      contributor_names: { [mockCurrentUser.id]: 'Canonical contributor' },
    });

    fireEvent.click(screen.getByRole('button', { name: /save to github/i }));
    expect(await screen.findByRole('button', { name: 'Saved!' })).toBeVisible();
    const [, content, , expectedSha] = save.mock.calls[1];
    expect(expectedSha).toBe('first-save');
    expect(parseArticleDocument(content)).toMatchObject({
      content: expect.stringContaining('Newer body.'),
      data: { title: 'Newer title' },
    });
    expect(browserDraftKeys()).toHaveLength(0);
  });

  it('stops showing Saved and backs up new edits against the confirmed revision', async () => {
    render(<Editor initialContent={authorMarkdown} initialSha="original" filePath="editorial/test.md" isEditor isAuthor currentUser={mockCurrentUser} />);
    fireEvent.click(screen.getByRole('button', { name: 'Markdown' }));
    const view = EditorView.findFromDOM(screen.getByLabelText('Article Markdown'))!;
    act(() => view.dispatch({ changes: { from: view.state.doc.length, insert: 'First edit.' } }));
    fireEvent.click(screen.getByRole('button', { name: /save to github/i }));
    expect(await screen.findByRole('button', { name: 'Saved!' })).toBeVisible();
    act(() => view.dispatch({ changes: { from: view.state.doc.length, insert: 'Second edit.' } }));
    expect(screen.getByRole('button', { name: /save to github/i })).toBeEnabled();
    expect(browserDraftKeys()).toHaveLength(1);
    expect(JSON.parse(localStorage.getItem(browserDraftKeys()[0])!)).toMatchObject({
      baseSha: 'saved-sha', body: expect.stringContaining('Second edit.'),
    });
  });

  it.each([
    ['Next.js body', 'ก'.repeat(350_000)],
    ['React argument', 'a'.repeat(1_000_000)],
  ])('explains a save request that exceeds the %s size limit', async (_, abstract) => {
    const source = stringifyArticleDocument('# Draft\n', {
      review_status: 'drafting', active_author: mockCurrentUser.id,
      abstract,
    });
    render(<Editor initialContent={source} filePath="editorial/test.md" isEditor isAuthor currentUser={mockCurrentUser} />);
    fireEvent.click(screen.getByRole('button', { name: /save to github/i }));

    expect(await screen.findByRole('alert')).toHaveTextContent('This article is too large to save in Studio.');
    expect(githubActions.saveMarkdownFile).not.toHaveBeenCalled();
  });

  it.each(['before submission', 'during submission'])('protects unsaved edits when a deployment changes %s', async timing => {
    const originalFetch = global.fetch;
    const app = 's1-' + 'a'.repeat(64);
    process.env.NEXT_PUBLIC_STUDIO_BUILD = app + '-1-1';
    let build = process.env.NEXT_PUBLIC_STUDIO_BUILD;
    global.fetch = jest.fn(async () => ({ ok: true, headers: { get: () => build } } as unknown as Response));
    try {
      render(<Editor initialContent={authorMarkdown} initialSha="original" filePath="editorial/test.md" isEditor isAuthor currentUser={mockCurrentUser} />);
      const title = screen.getByLabelText('Article heading');
      fireEvent.change(title, { target: { value: 'Before deployment' } });
      if (timing === 'before submission') {
        build = app + '-2-1';
        await act(async () => { fireEvent(window, new Event('online')); });
        expect(screen.queryByText('Reload the tab')).toBeNull();
      }
      else jest.mocked(githubActions.saveMarkdownFile).mockRejectedValueOnce(new Error(reloadMessage));
      fireEvent.click(screen.getByRole('button', { name: /save to github/i }));
      const reload = await screen.findByRole('button', { name: 'Reload the tab' });
      expect(githubActions.saveMarkdownFile).toHaveBeenCalledTimes(timing === 'before submission' ? 0 : 1);
      expect(githubActions.confirmArticleSave).not.toHaveBeenCalled();
      fireEvent.change(title, { target: { value: 'After deployment' } });
      const [key] = browserDraftKeys();
      expect(localStorage.getItem(key)).toContain('After deployment');
      localStorage.removeItem(key);
      fireEvent.click(reload);
      expect(screen.getByRole('button', { name: 'Download Markdown' })).toBeVisible();
      expect(title).toHaveValue('After deployment');
    } finally {
      global.fetch = originalFetch;
      delete process.env.NEXT_PUBLIC_STUDIO_BUILD;
    }
  });

  it.each([
    ['rich text', 'same revision'],
    ['Markdown', 'same revision'],
    ['rich text', 'new Git revision'],
    ['Markdown', 'invalid history'],
  ])('resumes %s after a deployment with %s', async (mode, scenario) => {
    const props = { initialContent: authorMarkdown, initialSha: 'original', filePath: 'editorial/test.md', isEditor: true, isAuthor: true, currentUser: mockCurrentUser };
    const key = `thaioml.studio.resume.${mockCurrentUser.id}.editorial%2Ftest.md`;
    const first = render(<Editor {...props} />);
    const rich = (root: HTMLElement) => (root.querySelector('.ProseMirror') as HTMLElement & { editor: TiptapEditor }).editor;
    const markdown = () => EditorView.findFromDOM(screen.getByLabelText('Article Markdown'))!;
    if (mode === 'Markdown') {
      fireEvent.click(screen.getByRole('button', { name: 'Markdown' }));
      const view = markdown();
      act(() => {
        for (const insert of [' edit-one', ' edit-two']) {
          view.dispatch({ changes: { from: view.state.doc.length, insert }, annotations: isolateHistory.of('full') });
        }
        undoMarkdown(view);
        view.dispatch({ selection: { anchor: 3, head: 7 } });
      });
      view.scrollDOM.scrollTop = 42;
    } else {
      const editor = rich(first.container);
      act(() => {
        for (const insert of [' edit-one', ' edit-two']) {
          editor.view.dispatch(closeHistory(editor.state.tr).insertText(insert, 2));
        }
        undo(editor.state, editor.view.dispatch);
        editor.commands.setTextSelection({ from: 3, to: 7 });
      });
      fireEvent.click(screen.getAllByRole('button', { name: 'Insert / Edit Link' })[0]);
      fireEvent.change(screen.getByLabelText('Medical term or SNOMED CT ID'), { target: { value: 'Hypertension' } });
      fireEvent.click(screen.getByRole('button', { name: 'Search' }));
      await screen.findByRole('button', { name: /Hypertension \(disorder\)/ });
    }
    jest.useFakeTimers();
    const consoleError = console.error;
    const errors = jest.spyOn(console, 'error').mockImplementation((...args) => {
      // jsdom keeps the page mounted after location.reload().
      if (!String(args[0]).includes('Not implemented: navigation')) consoleError(...args);
    });
    try {
      fireEvent.compositionStart(document.body);
      act(() => window.dispatchEvent(new Event(reloadEvent)));
      act(() => jest.advanceTimersByTime(16_000));
      expect(sessionStorage.getItem(key)).toBeNull();
      fireEvent.compositionEnd(document.body);
      act(() => jest.advanceTimersByTime(16_000));
      expect(sessionStorage.getItem(key)).toBeTruthy();
      first.unmount();
      if (scenario === 'invalid history') {
        const snapshot = JSON.parse(sessionStorage.getItem(key)!);
        snapshot.raw.state.history = { done: null, undone: [] };
        sessionStorage.setItem(key, JSON.stringify(snapshot));
      }
      const second = render(<Editor {...props} initialSha={scenario === 'new Git revision' ? 'new' : props.initialSha} />);
      await act(async () => jest.advanceTimersByTimeAsync(30));
      act(() => jest.advanceTimersByTime(30));
      expect(sessionStorage.getItem(key)).toBeNull();
      if (scenario === 'new Git revision') {
        expect(screen.getByRole('dialog', { name: 'Recover unsaved edits' })).toHaveTextContent('GitHub has changed');
        expect(rich(second.container).state.doc.textContent).not.toContain(' edit-one');
        return;
      }
      expect(screen.queryByRole('dialog', { name: 'Recover unsaved edits' })).not.toBeInTheDocument();
      if (scenario === 'invalid history') {
        expect(markdown().state.doc.toString()).toContain(' edit-one');
        expect(screen.getByText(/Markdown undo and redo history could not be restored/)).toBeVisible();
        return;
      }
      if (mode === 'Markdown') {
        const view = markdown();
        expect(view.state.selection.main).toMatchObject({ anchor: 3, head: 7 });
        expect(view.scrollDOM.scrollTop).toBe(42);
        expect(view.state.toJSON({ history: historyField }).doc).toContain(' edit-one');
        act(() => { expect(undoMarkdown(view)).toBe(true); });
        expect(view.state.doc.toString()).not.toContain(' edit-one');
        act(() => { expect(redoMarkdown(view)).toBe(true); expect(redoMarkdown(view)).toBe(true); });
        expect(view.state.doc.toString()).toContain(' edit-one edit-two');
      } else {
        const editor = rich(second.container);
        expect(screen.getByLabelText('Medical term or SNOMED CT ID')).toHaveValue('Hypertension');
        expect(screen.getByRole('button', { name: 'Save link' })).toBeEnabled();
        expect(editor.state.selection).toMatchObject({ from: 3, to: 7 });
        act(() => { expect(undo(editor.state, editor.view.dispatch)).toBe(true); });
        expect(editor.state.doc.textContent).not.toContain(' edit-one');
        act(() => {
          expect(redo(editor.state, editor.view.dispatch)).toBe(true);
          expect(redo(editor.state, editor.view.dispatch)).toBe(true);
        });
        expect(editor.state.doc.textContent).toContain(' edit-two');
      }
      expect(githubActions.saveMarkdownFile).not.toHaveBeenCalled();
    } finally {
      errors.mockRestore();
      jest.useRealTimers();
      sessionStorage.removeItem(key);
      sessionStorage.removeItem('thaioml.studio.lastAutoReload');
    }
  });

  it.each(['new', 'saved', 'changed template'])('protects pitch edits across a deployment (%s)', async scenario => {
    const props = {
      initialContent: stringifyArticleDocument('Pitch body', { title: 'Pitch', review_status: 'pitch', active_author: mockCurrentUser.id }),
      initialSha: scenario === 'saved' ? 'original' : null,
      filePath: 'editorial/test.md', isEditor: true, isAuthor: true, currentUser: mockCurrentUser,
    };
    jest.useFakeTimers();
    try {
      const first = render(<Editor {...props} />);
      fireEvent.change(screen.getByPlaceholderText('Short list of key clinical points...'), { target: { value: 'My abstract' } });
      act(() => window.dispatchEvent(new Event(reloadEvent)));
      act(() => jest.advanceTimersByTime(16_000));
      expect(sessionStorage.getItem('thaioml.studio.lastAutoReload')).toBeTruthy();
      first.unmount();

      if (scenario === 'changed template') props.initialContent += 'Changed';
      render(<Editor {...props} />);
      await act(async () => jest.advanceTimersByTimeAsync(30));
      if (scenario === 'changed template') {
        expect(screen.getByRole('dialog', { name: 'Recover unsaved edits' })).toBeVisible();
      } else {
        expect(screen.getByPlaceholderText('Short list of key clinical points...')).toHaveValue('My abstract');
      }
      expect(githubActions.saveMarkdownFile).not.toHaveBeenCalled();
    } finally {
      jest.useRealTimers();
    }
  });

  it('resumes unsaved assignment and credit changes for an authorized editor', async () => {
    const { content, data } = parseArticleDocument(authorMarkdown);
    const contributor = { id: 'user_newEditor', name: 'New Editor' };
    const props = {
      initialContent: stringifyArticleDocument(content, { ...data, assigned_editor: 'user_previousEditor' }),
      initialSha: 'original', filePath: 'editorial/test.md', isEditor: true, isAuthor: true, currentUser: mockCurrentUser,
    };
    const originalFetch = globalThis.fetch;
    globalThis.fetch = jest.fn().mockResolvedValue({ ok: true, json: async () => [contributor] });
    jest.useFakeTimers();
    try {
      const first = render(<Editor {...props} />);
      fireEvent.click(screen.getByRole('button', { name: 'Metadata' }));
      fireEvent.click(within(screen.getByRole('group', { name: 'Assigned Editor' })).getByRole('button', { name: /Remove/ }));
      fireEvent.change(within(screen.getByRole('group', { name: 'Editors' })).getByRole('textbox'), { target: { value: contributor.name } });
      await act(async () => jest.advanceTimersByTimeAsync(400));
      fireEvent.click(screen.getByText(contributor.name));

      act(() => window.dispatchEvent(new Event(reloadEvent)));
      act(() => jest.advanceTimersByTime(16_000));
      expect(sessionStorage.getItem('thaioml.studio.lastAutoReload')).toBeTruthy();
      first.unmount();

      render(<Editor {...props} />);
      await act(async () => jest.advanceTimersByTimeAsync(30));
      expect(screen.queryByRole('dialog', { name: 'Recover unsaved edits' })).not.toBeInTheDocument();
      const draft = JSON.parse(localStorage.getItem(browserDraftKeys()[0])!);
      const metadata = parseArticleDocument(draft.metadata).data;
      expect(metadata.assigned_editor).toBe('');
      expect(metadata.editors).toEqual([contributor.id]);
    } finally {
      globalThis.fetch = originalFetch;
      jest.useRealTimers();
    }
  });

  it('waits for a pending synonym before preparing a reload', () => {
    jest.useFakeTimers();
    try {
      render(<Editor initialContent={authorMarkdown} initialSha="original" filePath="editorial/test.md" isEditor isAuthor currentUser={mockCurrentUser} />);
      fireEvent.click(screen.getByRole('button', { name: 'Metadata' }));
      const input = screen.getByLabelText('Synonyms and abbreviations');
      fireEvent.change(input, { target: { value: 'HTN' } });
      act(() => window.dispatchEvent(new Event(reloadEvent)));
      act(() => jest.advanceTimersByTime(16_000));
      expect(sessionStorage.getItem('thaioml.studio.lastAutoReload')).toBeNull();
      expect(input).toHaveValue('HTN');
      fireEvent.click(screen.getByRole('button', { name: 'Add synonym' }));
      act(() => jest.advanceTimersByTime(16_000));
      expect(sessionStorage.getItem('thaioml.studio.lastAutoReload')).toBeTruthy();
    } finally {
      jest.useRealTimers();
    }
  });

  it('offers manual recovery when a stale terminology search cannot be captured', async () => {
    const setItem = Storage.prototype.setItem;
    const storage = jest.spyOn(Storage.prototype, 'setItem').mockImplementation(function (this: Storage, key, value) {
      if (this === sessionStorage && key.startsWith('thaioml.studio.resume.')) {
        throw new DOMException('Storage is full', 'QuotaExceededError');
      }
      setItem.call(this, key, value);
    });
    jest.mocked(getSnomedSuggestion).mockRejectedValueOnce(new Error(reloadMessage));
    jest.useFakeTimers();
    try {
      render(<Editor initialContent={authorMarkdown} initialSha="original" filePath="editorial/test.md" isEditor isAuthor currentUser={mockCurrentUser} />);
      fireEvent.click(screen.getAllByRole('button', { name: 'Insert / Edit Link' })[0]);
      const search = screen.getByLabelText('Medical term or SNOMED CT ID');
      fireEvent.change(search, { target: { value: 'Hypertension' } });
      fireEvent.click(screen.getByRole('button', { name: 'Search' }));
      expect(await screen.findByText(/Pause editing to let Studio reload/)).toBeVisible();

      act(() => jest.advanceTimersByTime(16_000));
      expect(screen.getByRole('alert')).toHaveTextContent('Copy your search, close this dialog');
      expect(search).toHaveValue('Hypertension');
      expect(sessionStorage.getItem('thaioml.studio.lastAutoReload')).toBeNull();
      fireEvent.click(screen.getByRole('button', { name: 'Cancel' }));
      expect(screen.getByRole('button', { name: 'Reload the tab' })).toBeVisible();
    } finally {
      storage.mockRestore();
      jest.useRealTimers();
    }
  });

  it('restores Markdown and article metadata from this browser and clears the backup after save', async () => {
    const props = { initialContent: authorMarkdown, initialSha: 'original', filePath: 'editorial/test.md', isEditor: true, isAuthor: true, currentUser: mockCurrentUser };
    const first = render(<Editor {...props} />);
    fireEvent.click(screen.getByRole('button', { name: 'Metadata' }));
    fireEvent.change(screen.getByLabelText('Title'), { target: { value: 'Recovered title' } });
    fireEvent.click(screen.getByRole('button', { name: 'Markdown' }));
    const view = EditorView.findFromDOM(screen.getByLabelText('Article Markdown'))!;
    act(() => view.dispatch({ changes: { from: view.state.doc.length, insert: '\nRecover this edit.\n' } }));
    first.unmount();

    const second = render(<Editor {...props} />);
    const dialog = await screen.findByRole('dialog', { name: 'Recover unsaved edits' });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Close dialog' }));
    expect(screen.queryByRole('dialog', { name: 'Recover unsaved edits' })).not.toBeInTheDocument();
    expect(browserDraftKeys()).toHaveLength(1);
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
    const props = { initialContent: authorMarkdown, initialSha: 'original', filePath: 'editorial/test.md', isEditor: true, isAuthor: true, currentUser: mockCurrentUser };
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

    render(<Editor {...props} initialContent={authorMarkdown + '\nLatest GitHub edit.\n'} initialSha="new-revision" />);
    expect(screen.getByRole('dialog', { name: 'Recover unsaved edits' })).toBeVisible();
    expect(screen.getByRole('button', { name: 'Restore browser draft' })).toBeEnabled();
    expect(screen.getByText(/GitHub has changed since this copy/)).toBeVisible();
    fireEvent.click(screen.getByText('View or copy Markdown'));
    expect((screen.getByLabelText('Browser draft Markdown') as HTMLTextAreaElement).value).toContain('Older unsaved edit.');
    fireEvent.click(screen.getByRole('button', { name: 'Discard browser draft' }));
    expect(screen.queryByRole('dialog', { name: 'Recover unsaved edits' })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Browser drafts' })).not.toBeInTheDocument();
    expect(browserDraftKeys()).toHaveLength(0);
    expect(screen.getByText('Latest GitHub edit.')).toBeVisible();
    expect(githubActions.saveMarkdownFile).not.toHaveBeenCalled();
  });

  it('restores a stale browser draft as unsaved edits against the latest GitHub revision', async () => {
    const props = { initialContent: authorMarkdown, initialSha: 'original', filePath: 'editorial/test.md', initialIsStaged: true, isEditor: true, isAuthor: true, currentUser: mockCurrentUser };
    const first = render(<Editor {...props} />);
    fireEvent.click(screen.getByRole('button', { name: 'Markdown' }));
    const view = EditorView.findFromDOM(screen.getByLabelText('Article Markdown'))!;
    act(() => view.dispatch({ changes: { from: view.state.doc.length, insert: '\nBrowser-only edit.\n' } }));
    first.unmount();

    const latest = authorMarkdown + '\nNew GitHub paragraph.\n';
    const { container } = render(<Editor {...props} initialContent={latest} initialSha="new-revision" />);
    const dialog = screen.getByRole('dialog', { name: 'Recover unsaved edits' });
    expect(within(dialog).getByText(/Newer changes may be lost/)).toBeVisible();
    fireEvent.click(within(dialog).getByRole('button', { name: 'Restore browser draft' }));
    expect(screen.getByText('Browser-only edit.')).toBeVisible();
    expect(githubActions.saveMarkdownFile).not.toHaveBeenCalled();
    expect(browserDraftKeys()).toHaveLength(1);
    expect(JSON.parse(localStorage.getItem(browserDraftKeys()[0])!)).toMatchObject({ baseSha: 'new-revision', body: expect.stringContaining('Browser-only edit.') });

    toggleComparison();
    chooseSelectOption(screen.getByLabelText('Compare with'), /^Last saved/);
    expect(container.querySelector('.article-diff-removed')).toHaveTextContent('New GitHub paragraph');
    expect(container.querySelector('.article-diff-added')).toHaveTextContent('Browser-only edit');
    toggleComparison();
    fireEvent.click(screen.getByRole('button', { name: /save to github/i }));
    await screen.findByRole('button', { name: 'Saved!' });
    expect(githubActions.saveMarkdownFile).toHaveBeenCalledWith(props.filePath, expect.stringContaining('Browser-only edit.'), expect.any(String), 'new-revision', undefined);
    expect(browserDraftKeys()).toHaveLength(0);
  });

  it('removes an obsolete publication backup when reopening a published article for revision', () => {
    const filePath = 'editorial/test.md';
    const key = `thaioml.studio.draft.${mockCurrentUser.id}.${encodeURIComponent(filePath)}.fixture`;
    const backup = { baseSha: 'published-sha', body: 'Clinical content.\n', updatedAt: Date.now() };
    localStorage.setItem(key, JSON.stringify({
      ...backup, metadata: stringifyArticleDocument('', { title: 'Article', review_status: 'published' }),
    }));
    render(<Editor initialContent={authorMarkdown} initialSha={backup.baseSha} initialIsStaged={false}
      filePath={filePath} isEditor currentUser={mockCurrentUser} />);
    expect(screen.queryByRole('button', { name: 'Browser drafts' })).not.toBeInTheDocument();
    expect(localStorage.getItem(key)).toBeNull();
  });

  it('imports complete Markdown into the editor while preserving the current saved revision and review history', async () => {
    const original = parseArticleDocument(authorMarkdown);
    const review = { reviewer: 'user_prof', kind: 'professional', revision: 'a'.repeat(64), reviewed_at: '2026-12-10T12:00:00Z', recorded_by: 'user_prof' };
    const latest = stringifyArticleDocument(original.content, { ...original.data, review_history: [review] });
    const imported = stringifyArticleDocument('Imported treatment [@ref].\n', {
      ...original.data, title: 'Imported title', abstract: 'Imported abstract', review_status: 'published',
      references: [{ id: 'ref', text: 'Imported reference' }], snomed_links: { treatment: '123 | Treatment' },
      comments: [{ ...original.data.comments[0], content: 'Imported comment' }],
      review_history: [],
    });
    const { container } = render(<Editor initialContent={latest} initialSha="latest" initialIsStaged filePath="editorial/test.md" isEditor isAuthor currentUser={mockCurrentUser} />);
    const menuTrigger = screen.getByRole('button', { name: 'Article actions' });
    expect(menuTrigger.compareDocumentPosition(screen.getByTitle('Undo (Ctrl+Z)')) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    fireEvent.click(menuTrigger);
    fireEvent.pointerDown(screen.getByLabelText('Article heading'));
    expect(menuTrigger).toHaveAttribute('aria-expanded', 'false');
    fireEvent.click(openArticleActions().getByRole('button', { name: 'Import Markdown' }));
    const dialog = screen.getByRole('dialog', { name: 'Import Markdown' });
    fireEvent.change(within(dialog).getByLabelText('Complete article Markdown'), { target: { value: imported } });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Import into editor' }));
    expect(screen.queryByRole('dialog', { name: 'Import Markdown' })).not.toBeInTheDocument();
    expect(screen.getByLabelText('Article heading')).toHaveValue('Imported title');
    expect(container.querySelector('.ProseMirror')).toHaveTextContent('Imported treatment');
    const actions = openArticleActions();
    expect(actions.getByRole('button', { name: 'Import Markdown' })).toBeDisabled();
    fireEvent.keyDown(actions.getByRole('button', { name: 'Show comparison' }), { key: 'Escape' });
    expect(menuTrigger).toHaveAttribute('aria-expanded', 'false');
    expect(menuTrigger).toHaveFocus();
    expect(githubActions.saveMarkdownFile).not.toHaveBeenCalled();
    expect(browserDraftKeys()).toHaveLength(1);
    fireEvent.click(screen.getByRole('button', { name: /save to github/i }));
    await screen.findByRole('button', { name: 'Saved!' });
    const call = jest.mocked(githubActions.saveMarkdownFile).mock.calls[0];
    expect(call[3]).toBe('latest');
    expect(parseArticleDocument(call[1])).toEqual({ content: 'Imported treatment [@ref].\n', data: expect.objectContaining({
      title: 'Imported title', abstract: 'Imported abstract', review_status: 'drafting', active_author: mockCurrentUser.id, review_history: [review],
      references: [{ id: 'ref', text: 'Imported reference' }], snomed_links: { treatment: '123 | Treatment' },
      comments: [expect.objectContaining({ content: 'Imported comment' })],
    }) });
    expect(githubActions.moveMarkdownFile).not.toHaveBeenCalled();
  });

  it.each(['imports', 'restores'])('%s author edits with the latest assignments and workflow stage', async method => {
    const author = { id: 'user_Author1', name: 'Author', username: 'author', role: 'author' };
    const filePath = 'editorial/article.md';
    const saved = {
      title: 'Article', review_status: 'drafting', active_author: author.id, authors: [author.id],
      assigned_reviewers: ['user_Reviewer1'], ai_assistance: 'none',
    };
    const older = { title: 'Edited article', review_status: 'pitch', ai_assistance: 'none' };
    const body = 'Author edit.\n';
    const source = stringifyArticleDocument('Saved body.\n', saved);
    if (method === 'restores') {
      localStorage.setItem(`thaioml.studio.draft.${author.id}.${encodeURIComponent(filePath)}.fixture`,
        JSON.stringify({ baseSha: 'older', body, metadata: stringifyArticleDocument('', older), updatedAt: Date.now() }));
    }
    render(<Editor initialContent={source} initialSha="latest" initialIsStaged filePath={filePath}
      isAuthor currentUser={author} />);
    if (method === 'imports') {
      fireEvent.click(openArticleActions().getByRole('button', { name: 'Import Markdown' }));
      const dialog = screen.getByRole('dialog', { name: 'Import Markdown' });
      fireEvent.change(within(dialog).getByLabelText('Complete article Markdown'), {
        target: { value: stringifyArticleDocument(body, older) },
      });
      fireEvent.click(within(dialog).getByRole('button', { name: 'Import into editor' }));
    } else {
      fireEvent.click(screen.getByRole('button', { name: 'Restore browser draft' }));
    }
    fireEvent.click(screen.getByRole('button', { name: 'Save to GitHub' }));
    await screen.findByRole('button', { name: 'Saved!' });
    const [, content, , expectedSha] = jest.mocked(githubActions.saveMarkdownFile).mock.calls[0];
    expect(expectedSha).toBe('latest');
    const proposed = parseArticleDocument(content);
    expect(proposed.content).toBe(body);
    expect(proposed.data).toMatchObject({ ...saved, title: older.title });
    await expect(prepareEditorialDocument({ previous: parseArticleDocument(source), proposed,
      actor: { userId: author.id, roles: ['author'] }, contributorAccount: async () => ({ roles: ['reviewer'] }) })).resolves.toBeDefined();
  });

  it('rejects incomplete or malformed imports without replacing the open article', async () => {
    render(<Editor initialContent={authorMarkdown} initialSha="original" filePath="editorial/test.md" isEditor isAuthor currentUser={mockCurrentUser} />);
    fireEvent.click(openArticleActions().getByRole('button', { name: 'Import Markdown' }));
    const dialog = screen.getByRole('dialog', { name: 'Import Markdown' });
    const input = within(dialog).getByLabelText('Complete article Markdown');
    const submit = within(dialog).getByRole('button', { name: 'Import into editor' });
    fireEvent.change(input, { target: { value: 'Teaching text only.' } });
    fireEvent.click(submit);
    expect(within(dialog).getByRole('alert')).toHaveTextContent('Paste the complete article Markdown');
    fireEvent.change(input, { target: { value: stringifyArticleDocument('Invalid mapping.', { title: 'Bad title', review_status: 'drafting', active_author: mockCurrentUser.id, snomed_links: { term: 'invalid' } }) } });
    fireEvent.click(submit);
    expect(within(dialog).getByRole('alert')).toHaveTextContent('Invalid terminology mapping');
    fireEvent.click(within(dialog).getByRole('button', { name: 'Cancel' }));
    expect(screen.getByLabelText('Article heading')).toHaveValue('Management of Essential Hypertension');
    expect(browserDraftKeys()).toHaveLength(0);
    expect(githubActions.saveMarkdownFile).not.toHaveBeenCalled();
  });

  it('prompts for recovery after a refresh when the only edit is a submitted reply', async () => {
    const props = { initialContent: authorMarkdown, initialSha: 'original', filePath: 'editorial/test.md', isEditor: true, isAuthor: true, currentUser: mockCurrentUser };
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

});
