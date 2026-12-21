import { chooseSelectOption } from './select-field-helpers';
import { sampleMarkdown, mockCurrentUser } from './editor-fixtures';
import '@testing-library/jest-dom';
import { act, render, screen, fireEvent, waitFor, within } from '@testing-library/react';
import Editor from '@/components/cms/Editor';
import * as githubActions from '@/app/actions/github';
import { parseArticleDocument, stringifyArticleDocument } from '@/lib/article-document';
import { prepareArticleComments } from '@/lib/editorial-review';
import type { Editor as TiptapEditor } from '@tiptap/react';

describe('Editor editorial workflow', () => {
  it('adds a reviewer annotation in rich text and resolves it in Markdown without reformatting the body', async () => {
    const reviewer = { id: 'user_Reviewer1', name: 'Reviewer', username: 'reviewer', role: 'reviewer' };
    const source = stringifyArticleDocument('First paragraph.\n\n* Item\n', {
      title: 'Article', review_status: 'in_review', assigned_reviewers: [reviewer.id],
    });
    const actor = { userId: reviewer.id, roles: ['reviewer'] };
    let saved = source;
    jest.mocked(githubActions.saveMarkdownFile)
      .mockImplementationOnce(async (_path, payload) => {
        saved = prepareArticleComments(saved, parseArticleDocument(saved), payload, actor);
        return { success: true, content: saved, sha: 'comment-sha' };
      });
    const { container } = render(<Editor initialContent={source} initialSha="saved-sha" initialIsStaged
      filePath="editorial/article.md" isReviewer currentUser={reviewer} />);
    const editor = (container.querySelector('.ProseMirror') as HTMLElement & { editor: TiptapEditor }).editor;
    await act(async () => { editor.commands.setTextSelection({ from: 1, to: 6 }); });
    const body = editor.view.dom;
    expect(body).toHaveAttribute('contenteditable', 'false');
    body.focus();
    expect(body).toHaveFocus();
    expect(fireEvent.keyDown(body, { key: 'k', ctrlKey: true })).toBe(true);
    expect(fireEvent.keyDown(body, { key: 'm', ctrlKey: true, altKey: true })).toBe(false);
    const composer = screen.getByPlaceholderText(/Add your review comment/);
    fireEvent.change(composer, { target: { value: 'Reviewer note' } });
    await act(async () => { fireEvent.keyDown(composer, { key: 'Enter', ctrlKey: true }); });
    expect(githubActions.saveMarkdownFile).toHaveBeenCalledWith('editorial/article.md', expect.any(String), expect.any(String), 'saved-sha', { commentsOnly: true });
    expect(parseArticleDocument(saved).content).toMatch(/<mark [^>]+>First<\/mark> paragraph\.\n\n\* Item\n/);

    jest.mocked(githubActions.saveMarkdownFile).mockImplementationOnce(async (_path, payload) => {
      saved = prepareArticleComments(saved, parseArticleDocument(saved), payload, actor);
      return { success: true, content: saved, sha: 'resolved-sha' };
    });
    fireEvent.click(screen.getByRole('button', { name: 'Markdown' }));
    await act(async () => { fireEvent.click(screen.getByTitle('Mark as resolved')); });
    expect(githubActions.saveMarkdownFile).toHaveBeenLastCalledWith('editorial/article.md', expect.any(String), expect.any(String), 'comment-sha', { commentsOnly: true });

    const proposed = parseArticleDocument(saved);
    expect(proposed.content).toMatch(/<mark [^>]+>First<\/mark> paragraph\.\n\n\* Item\n/);
    expect(proposed.content).toContain('data-resolved="true"');
    expect(proposed.data.comments[0].status).toBe('resolved');
  });

  it('anchors the comment to the original passage after edits and a selection change', async () => {
    const source = stringifyArticleDocument('First second.\n', { title: 'Article', review_status: 'drafting', active_author: mockCurrentUser.id });
    let saved = source;
    jest.mocked(githubActions.saveMarkdownFile).mockImplementationOnce(async (_path, payload) => {
      saved = prepareArticleComments(source, parseArticleDocument(source), payload,
        { userId: mockCurrentUser.id, roles: ['editor', 'author'] });
      return { success: true, content: saved, sha: 'comment-sha' };
    });
    const { container } = render(<Editor initialContent={source} initialSha="saved-sha" filePath="editorial/article.md"
      isEditor isAuthor currentUser={mockCurrentUser} />);
    const editor = (container.querySelector('.ProseMirror') as HTMLElement & { editor: TiptapEditor }).editor;
    await act(async () => { editor.commands.setTextSelection({ from: 1, to: 6 }); });
    fireEvent.click(screen.getByRole('button', { name: 'Comment' }));
    await act(async () => {
      editor.commands.insertContentAt(1, 'New ');
      editor.commands.setTextSelection({ from: 11, to: 17 });
    });
    const composer = screen.getByPlaceholderText(/Add your review comment/);
    fireEvent.change(composer, { target: { value: 'About the first word' } });
    await act(async () => { fireEvent.keyDown(composer, { key: 'Enter', ctrlKey: true }); });
    const proposed = parseArticleDocument(saved);
    expect(proposed.data.comments[0].highlightedText).toBe('First');
    expect(proposed.content).toMatch(/^<mark [^>]+>First<\/mark> second/);
    expect(container.querySelector('.ProseMirror')).toHaveTextContent('New First second.');
  });

  it('keeps the note in the composer when the selected text was deleted', async () => {
    const source = stringifyArticleDocument('First second.\n', { title: 'Article', review_status: 'drafting', active_author: mockCurrentUser.id });
    const { container } = render(<Editor initialContent={source} filePath="editorial/article.md"
      isEditor isAuthor currentUser={mockCurrentUser} />);
    const editor = (container.querySelector('.ProseMirror') as HTMLElement & { editor: TiptapEditor }).editor;
    await act(async () => { editor.commands.setTextSelection({ from: 1, to: 6 }); });
    fireEvent.click(screen.getByRole('button', { name: 'Comment' }));
    const composer = screen.getByPlaceholderText(/Add your review comment/);
    fireEvent.change(composer, { target: { value: 'Keep this note' } });
    await act(async () => { editor.commands.deleteRange({ from: 1, to: 6 }); });
    fireEvent.keyDown(composer, { key: 'Enter', ctrlKey: true });
    expect(screen.getByRole('alertdialog', { name: 'Select the comment text again' })).toBeInTheDocument();
    expect(composer).toHaveValue('Keep this note');
    expect(container.querySelector('mark[data-comment-id]')).toBeNull();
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

  it('centers a selected comment mark inside the editor pane', () => {
    const { container } = render(
      <Editor initialContent={sampleMarkdown} filePath="editorial/hypertension.md"
        isEditor currentUser={mockCurrentUser} />,
    );
    fireEvent.click(screen.getByRole('button', { name: /Comments/ }));
    const mark = container.querySelector('mark[data-comment-id]')!;
    const pane = mark.closest<HTMLElement>('.overflow-y-auto')!;
    const scrollTo = jest.fn();
    Object.defineProperties(pane, {
      clientHeight: { value: 300 },
      scrollTo: { value: scrollTo },
    });
    pane.scrollTop = 50;
    jest.spyOn(pane, 'getBoundingClientRect').mockReturnValue(new DOMRect(0, 100, 500, 300));
    jest.spyOn(mark, 'getBoundingClientRect').mockReturnValue(new DOMRect(0, 500, 100, 20));

    fireEvent.click(screen.getByText('Consider adding renal function contraindications.'));

    expect(scrollTo).toHaveBeenCalledWith({ top: 310, behavior: 'smooth' });
    expect(mark).toHaveAttribute('data-active', 'true');
  });

  it('retries a comment-only save and keeps unsaved article edits for the next manual save', async () => {
    const source = sampleMarkdown.replace('user_authorSomchai', mockCurrentUser.id);
    const previous = parseArticleDocument(source);
    jest.mocked(githubActions.saveMarkdownFile)
      .mockRejectedValueOnce(new Error('Connection lost'))
      .mockImplementationOnce(async (_path, payload) => ({ success: true, content: prepareArticleComments(source,
        previous, payload, { userId: mockCurrentUser.id, roles: ['editor', 'author'] }), sha: 'comment-sha' }));
    const { container } = render(
      <Editor
        initialContent={source}
        initialSha="saved-sha"
        filePath="editorial/hypertension.md"
        isEditor isAuthor
        currentUser={mockCurrentUser}
      />
    );
    fireEvent.change(screen.getByLabelText('Article heading'), { target: { value: 'Unsaved title' } });
    const editor = (container.querySelector('.ProseMirror') as HTMLElement & { editor: TiptapEditor }).editor;
    act(() => { editor.commands.insertContentAt(1, 'Unsaved body. '); });
    fireEvent.click(screen.getByRole('button', { name: /Comments/ }));
    fireEvent.click(screen.getByTitle('Mark as resolved'));
    const retry = await screen.findByRole('button', { name: 'Retry saving comments' });
    const save = jest.mocked(githubActions.saveMarkdownFile);
    expect(save.mock.calls[0][4]).toEqual({ commentsOnly: true });
    expect(save.mock.calls[0][1]).not.toContain('Unsaved');
    await act(async () => { fireEvent.click(retry); });
    expect(save.mock.calls[1]).toEqual(save.mock.calls[0]);
    expect(screen.getByLabelText('Article heading')).toHaveValue('Unsaved title');
    expect(container.querySelector('.ProseMirror')).toHaveTextContent('Unsaved body.');
    expect(container.querySelector('mark[data-comment-id]')).toHaveAttribute('data-resolved', 'true');

    await act(async () => { fireEvent.click(screen.getByRole('button', { name: /save to github/i })); });
    const [, content, , sha, request] = save.mock.calls[2];
    expect(sha).toBe('comment-sha');
    expect(request).toBeUndefined();
    expect(content).toContain('Unsaved title');
    expect(content).toContain('Unsaved body.');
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
    const source = '---\ntitle: Review draft\nreview_status: in_review\nai_assistance: none\nactive_author: user_sira\nauthors: [user_sira]\nassigned_reviewers: [user_professor]\nassigned_student_reviewers: [user_student]\ncontributor_names: {user_professor: Professor}\n---\n\nClinical content.\n';
    const canonical = source.replace('in_review', 'approved').replace('---\n\nClinical', 'reviewers: [user_professor]\nlast_medical_review: "2026-12-12"\nreview_history:\n  - reviewer: user_professor\n    kind: professional\n    revision: abc\n    reviewed_at: "2026-12-12T00:00:00Z"\n    recorded_by: user_sira\n---\n\nClinical');
    jest.mocked(githubActions.saveMarkdownFile).mockResolvedValueOnce({ success: true, content: canonical, sha: 'approved-sha' });
    render(<Editor initialContent={source} initialSha="draft-sha" initialIsStaged filePath="editorial/test.md" isEditor currentUser={mockCurrentUser} />);
    fireEvent.click(screen.getByRole('button', { name: 'Metadata' }));
    fireEvent.click(screen.getByText('Record completed review'));
    const reviewer = screen.getByLabelText('Qualified reviewer');
    expect(reviewer).toHaveTextContent('Professor');
    fireEvent.click(reviewer);
    const reviewers = within(screen.getByRole('listbox'));
    expect(reviewers.queryByRole('option', { name: /student/i })).not.toBeInTheDocument();
    fireEvent.click(reviewers.getByRole('option', { name: 'Professor' }));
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
    expect(screen.getByText('Ready for editorial check')).toBeInTheDocument();
    expect(screen.getByText('2026-12-12')).toBeInTheDocument();
    fireEvent.click(screen.getByText('Record completed review'));
    expect(screen.getByRole('button', { name: 'Record review' })).toBeDisabled();
  });

  it('lets an assigned student reviewer confirm their own review without enabling article editing', async () => {
    const source = '---\ntitle: Draft\nreview_status: in_review\nai_assistance: none\nactive_author: user_sira\nauthors: [user_sira]\nassigned_reviewers: [user_professor]\nassigned_student_reviewers: [user_student]\ncontributor_names: {user_professor: Professor}\n---\n\nClinical content.\n';
    render(<Editor initialContent={source} initialSha="draft-sha" initialIsStaged filePath="editorial/test.md" isStudentReviewer currentUser="user_student" />);
    expect(screen.getByTitle('Bold (Ctrl+B)')).toBeDisabled();
    fireEvent.click(screen.getByRole('button', { name: 'Metadata' }));
    expect(screen.getByLabelText('Title')).toBeDisabled();
    expect(screen.queryByText('Record completed review')).not.toBeInTheDocument();
    fireEvent.click(screen.getByText('Confirm your review'));
    expect(screen.queryByRole('button', { name: 'Approve as editor' })).not.toBeInTheDocument();
    expect(screen.queryByRole('option', { name: 'Professor' })).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole('checkbox', { name: /I confirm that I have reviewed/i }));
    fireEvent.click(screen.getByRole('button', { name: 'Confirm review' }));
    await waitFor(() => expect(githubActions.saveMarkdownFile).toHaveBeenCalledWith(
      'editorial/test.md', source, expect.any(String), 'draft-sha',
      { kind: 'student', reviewer: 'user_student', confirmed: true },
    ));
  });

  it('hides both review confirmation controls from the author and unassigned reviewers', () => {
    const source = stringifyArticleDocument('Clinical content.', {
      title: 'Draft', review_status: 'in_review', ai_assistance: 'none',
      active_author: 'user_sira', authors: ['user_sira'],
      assigned_reviewers: ['user_professor'], assigned_student_reviewers: ['user_student'],
    });
    const props = { initialContent: source, initialSha: 'saved', filePath: 'editorial/test.md' };
    const { rerender } = render(<Editor {...props} currentUser="user_sira" isAuthor />);
    expect(screen.queryByText('Record completed review')).not.toBeInTheDocument();
    expect(screen.queryByText('Confirm your review')).not.toBeInTheDocument();
    rerender(<Editor {...props} currentUser="user_unassigned" isReviewer />);
    expect(screen.queryByText('Record completed review')).not.toBeInTheDocument();
    expect(screen.queryByText('Confirm your review')).not.toBeInTheDocument();
    rerender(<Editor {...props} currentUser="user_professor" isReviewer />);
    expect(screen.queryByText('Record completed review')).not.toBeInTheDocument();
    expect(screen.getByText('Confirm your review')).toBeInTheDocument();
  });

  it('lets an editor approve a saved article and then select Published without a reviewer', async () => {
    const source = '---\ntitle: Draft\nreview_status: in_review\nai_assistance: none\nactive_author: user_sira\nauthors: [user_sira]\n---\n\nClinical content.\n';
    render(<Editor initialContent={source} initialSha="draft-sha" initialIsStaged filePath="editorial/test.md" isEditor currentUser={mockCurrentUser} />);
    jest.mocked(githubActions.saveMarkdownFile).mockResolvedValueOnce({
      success: true, content: source.replace('in_review', 'approved'), sha: 'approved-sha',
    });
    expect(screen.queryByRole('button', { name: 'Publish' })).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Approve as editor' }));
    await waitFor(() => expect(screen.getByRole('button', { name: 'Publish' })).toBeEnabled());
    expect(githubActions.saveMarkdownFile).toHaveBeenCalledWith(
      'editorial/test.md', source, expect.any(String), 'draft-sha', { action: 'approve' },
    );
  });

  it('shows the override controls directly for senior editors and saves the selected stage in one action', async () => {
    const source = stringifyArticleDocument('Clinical content.\n', { title: 'Draft', review_status: 'pitch', active_author: 'user_sira', ai_assistance: 'none' });
    const props = { initialContent: source, initialSha: 'draft-sha', filePath: 'editorial/test.md', currentUser: mockCurrentUser, isEditor: true };
    const { rerender } = render(<Editor {...props} />);
    expect(screen.queryByRole('group', { name: 'Override stage' })).not.toBeInTheDocument();
    rerender(<Editor {...props} canOverrideStage />);
    const controls = within(screen.getByRole('group', { name: 'Override stage' }));
    const destination = controls.getByRole('combobox', { name: 'Override destination' });
    expect(destination).toBeVisible();
    fireEvent.click(destination);
    const destinations = within(screen.getByRole('listbox'));
    for (const name of ['Accepted', 'Drafting', 'In review', 'Ready for editorial check', 'Published']) {
      expect(destinations.getByRole('option', { name })).toBeVisible();
    }
    jest.mocked(githubActions.saveMarkdownFile).mockResolvedValueOnce({
      success: true, content: source.replace('review_status: pitch', 'review_status: drafting'), sha: 'overridden-sha',
    });
    fireEvent.click(destinations.getByRole('option', { name: 'Drafting' }));
    fireEvent.click(controls.getByRole('button', { name: 'Apply override' }));
    await waitFor(() => expect(screen.getByText('Drafting', { selector: '[data-status]' })).toBeVisible());
    expect(githubActions.saveMarkdownFile).toHaveBeenCalledTimes(1);
    expect(githubActions.saveMarkdownFile).toHaveBeenCalledWith(
      props.filePath, source, expect.any(String), props.initialSha, { action: 'override', status: 'drafting' },
    );
  });

  it('closes the article tab only after publication is acknowledged', async () => {
    const close = jest.spyOn(window, 'close').mockImplementation(() => {});
    const published = stringifyArticleDocument('Clinical content.\n', { title: 'Draft', review_status: 'published', active_author: 'user_sira', authors: ['user_sira'], ai_assistance: 'none' });
    const source = published.replace('review_status: published', 'review_status: approved') + '\n';
    jest.mocked(githubActions.moveMarkdownFile).mockResolvedValue({ success: true, content: published, sha: 'published-sha' });
    try {
      const { unmount } = render(<Editor initialContent={source} initialSha="draft-sha" initialIsStaged filePath="editorial/test.md" isEditor currentUser={mockCurrentUser} />);
      fireEvent.click(screen.getByRole('button', { name: 'Publish' }));
      const dialog = within(screen.getByRole('dialog', { name: 'Publish article' }));
      const weight = dialog.getByRole('combobox', { name: 'Significant contributions' });
      expect(weight).toHaveTextContent(/^0 ·/);
      chooseSelectOption(weight, /^3 ·/);
      const confirm = dialog.getByRole('button', { name: 'Confirm and publish' });
      expect(confirm).toBeDisabled();
      fireEvent.change(dialog.getByRole('textbox', { name: 'Rationale' }), { target: { value: 'Substantial teaching across multiple areas.' } });
      fireEvent.click(confirm);
      expect(dialog.getByRole('status')).toHaveTextContent('Publishing…');
      expect(confirm).toBeDisabled();
      expect(await screen.findByRole('alertdialog', { name: 'Article published' })).toBeInTheDocument();
      expect(githubActions.moveMarkdownFile).toHaveBeenCalledWith('editorial/test.md', 'articles/test.md', source,
        expect.any(String), 'draft-sha', null, { override: false, authorContribution: { weight: 3, rationale: 'Substantial teaching across multiple areas.' } });
      expect(close).not.toHaveBeenCalled();
      expect(localStorage.getItem(`thaioml.studio.changed.${mockCurrentUser.id}`)).not.toBeNull();
      fireEvent.click(screen.getByRole('button', { name: 'OK' }));
      expect(close).toHaveBeenCalledTimes(1);
      expect(Object.keys(localStorage).some(key => key.startsWith('thaioml.studio.draft.'))).toBe(false);
      unmount();

      render(<Editor initialContent={published.replace('review_status: published', 'review_status: drafting')} initialSha="published-sha" initialIsStaged={false} filePath="editorial/test.md" isEditor currentUser={mockCurrentUser} />);
      expect(screen.queryByRole('button', { name: 'Browser drafts' })).not.toBeInTheDocument();
    } finally {
      close.mockRestore();
    }
  });

  it('requires a saved revision before recording reviews', () => {
    const source = '---\ntitle: Draft\nreview_status: in_review\nai_assistance: none\nactive_author: user_sira\nauthors: [user_sira]\nassigned_reviewers: [user_professor]\n---\n\nClinical content.\n';
    render(<Editor initialContent={source} filePath="editorial/test.md" isEditor currentUser={mockCurrentUser} />);
    expect(screen.queryByText('Record completed review')).not.toBeInTheDocument();
    expect(screen.queryByText('Confirm your review')).not.toBeInTheDocument();
    expect(githubActions.saveMarkdownFile).not.toHaveBeenCalled();
  });

  it('keeps the reviewer toolbar visible and returns pending inline feedback without a reason', async () => {
    const reviewer = { id: 'user_reviewer', name: 'Reviewer', username: 'reviewer' };
    const source = stringifyArticleDocument('Clinical content.', {
      title: 'Draft', review_status: 'in_review', active_author: 'user_author', authors: ['user_author'],
      assigned_reviewers: [reviewer.id], ai_assistance: 'none',
    });
    jest.mocked(githubActions.saveMarkdownFile).mockImplementationOnce(async (_path, payload) => ({
      success: true, content: prepareArticleComments(source, parseArticleDocument(source), payload,
        { userId: reviewer.id, roles: ['reviewer'] }), sha: 'comment-sha',
    })).mockImplementationOnce(async (_path, content) => ({
      success: true, content: content.replace('in_review', 'drafting'), sha: 'returned-sha',
    }));
    const { container } = render(<Editor initialContent={source} initialSha="draft-sha"
      filePath="editorial/test.md" isReviewer currentUser={reviewer} />);
    fireEvent.click(screen.getByRole('button', { name: 'Article actions' }));
    expect(screen.getByRole('button', { name: 'Import Markdown' })).toBeDisabled();
    expect(screen.getByRole('button', { name: 'Show comparison' })).toBeEnabled();
    fireEvent.keyDown(screen.getByRole('button', { name: 'Article actions' }), { key: 'Escape' });
    const editor = (container.querySelector('.ProseMirror') as HTMLElement & { editor: TiptapEditor }).editor;
    await act(async () => { editor.commands.setTextSelection({ from: 1, to: 9 }); });
    fireEvent.click(screen.getByRole('button', { name: 'Comment' }));
    const sidebar = within(screen.getByRole('complementary', { name: 'Article details' }));
    expect(sidebar.getByText('“Clinical”')).toBeVisible();
    fireEvent.change(sidebar.getByPlaceholderText(/Add your review comment/), { target: { value: 'Clarify this wording.' } });
    await act(async () => { fireEvent.click(sidebar.getByRole('button', { name: 'Comment' })); });
    fireEvent.click(screen.getByRole('button', { name: 'Request changes' }));
    await waitFor(() => expect(githubActions.saveMarkdownFile).toHaveBeenCalledWith(
      'editorial/test.md', expect.stringContaining('Clarify this wording.'), expect.any(String), 'comment-sha',
      { action: 'request_changes' },
    ));
    expect(await screen.findByText('Drafting')).toBeVisible();
    expect(screen.getByTitle('Add Comment on Selection (Ctrl+Alt+M)')).toBeDisabled();
  });
});
