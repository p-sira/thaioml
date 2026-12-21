import { authorMarkdown, mockCurrentUser } from './editor-fixtures';
import '@testing-library/jest-dom';
import { act, render, screen, fireEvent, waitFor, within } from '@testing-library/react';
import Editor from '@/components/cms/Editor';
import * as githubActions from '@/app/actions/github';
import { getSnomedSuggestion } from '@/app/actions/medical';
import { EditorView } from '@codemirror/view';
import { EditorState } from '@codemirror/state';
import { parseArticleDocument, stringifyArticleDocument } from '@/lib/article-document';

describe('Editor content and interface', () => {
  it('shows the shortcuts for the current editor mode and restores focus on close', async () => {
    render(<Editor initialContent={authorMarkdown} filePath="editorial/test.md" isEditor isAuthor currentUser={mockCurrentUser} />);
    const help = screen.getByRole('button', { name: 'Keyboard shortcuts' });
    help.focus();
    fireEvent.click(help);
    const dialog = screen.getByRole('dialog', { name: 'Keyboard shortcuts' });
    expect(within(dialog).getByText('Insert or edit link')).toBeVisible();
    fireEvent.keyDown(dialog, { key: 'Escape' });
    await waitFor(() => expect(help).toHaveFocus());

    fireEvent.click(screen.getByRole('button', { name: 'Markdown' }));
    fireEvent.click(help);
    const markdownHelp = screen.getByRole('dialog', { name: 'Keyboard shortcuts' });
    expect(within(markdownHelp).getByText('Move focus out of Markdown')).toBeVisible();
    expect(within(markdownHelp).queryByText('Insert or edit link')).not.toBeInTheDocument();
  });

  it('transfers the visible article section between rich text and Markdown', () => {
    const body = 'Introduction.\n\n<!-- A source-only comment. -->\n\n## Evaluation\n\nEvaluation text.\n\n## Treatment\n\nTreatment text.\n';
    const source = stringifyArticleDocument(body, { title: 'Draft', review_status: 'drafting', active_author: mockCurrentUser.id });
    const { container } = render(<Editor initialContent={source} filePath="editorial/test.md" isEditor isAuthor currentUser={mockCurrentUser} />);
    const rich = container.querySelector('.ProseMirror')!;
    const scroller = rich.closest<HTMLElement>('.overflow-y-auto')!;
    const originalRect = HTMLElement.prototype.getBoundingClientRect;
    const geometry = jest.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockImplementation(function (this: HTMLElement) {
      if (this === scroller) return new DOMRect(0, 0, 500, 300);
      if (this.parentElement === rich) {
        const index = Array.from(rich.children).indexOf(this);
        return new DOMRect(0, 100 + index * 100 - scroller.scrollTop, 500, 90);
      }
      return originalRect.call(this);
    });
    const scrollIntoView = jest.spyOn(EditorView, 'scrollIntoView');
    try {
      scroller.scrollTop = 200;
      const toggle = screen.getByRole('button', { name: 'Markdown' });
      fireEvent.click(toggle);
      expect(scrollIntoView).toHaveBeenCalledWith(body.indexOf('## Evaluation'), { y: 'start', yMargin: 0 });
      expect(scroller.scrollTop).toBe(0);

      const view = EditorView.findFromDOM(screen.getByLabelText('Article Markdown'))!;
      act(() => view.dispatch({ changes: { from: body.indexOf('## Treatment'), insert: 'Added paragraph.\n\n' } }));
      view.scrollDOM.scrollTop = 100;
      jest.spyOn(view, 'posAtCoords').mockReturnValue(view.state.doc.toString().indexOf('## Treatment'));
      fireEvent.click(toggle);
      expect(scroller.scrollTop).toBe(500);
    } finally {
      geometry.mockRestore();
      scrollIntoView.mockRestore();
    }
  });

  it('edits the shared title from either location and saves it only in frontmatter', async () => {
    const { container } = render(<Editor initialContent={authorMarkdown} filePath="editorial/test.md" isEditor isAuthor currentUser={mockCurrentUser} />);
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
    expect(saved.content).toBe(parseArticleDocument(authorMarkdown).content.replace('# Management of Essential Hypertension\n\n', ''));
  });

  it('renders automatic mappings without rewriting Markdown and removes all occurrences together', async () => {
    const body = '# MS\n\nMS, **MS**, MS disease, MSs, ms, Self, `MS`, [MS](/existing).\n';
    const source = stringifyArticleDocument(body, {
      title: 'Draft', review_status: 'drafting', active_author: mockCurrentUser.id, snomed_id: '789',
      snomed_links: { MS: '123 | Multiple sclerosis', 'MS disease': '456 | Other concept', Self: '789 | Self' },
    });
    const { container } = render(<Editor initialContent={source} filePath="editorial/test.md" isEditor isAuthor currentUser={mockCurrentUser} />);
    const occurrences = () => container.querySelectorAll('.ProseMirror [data-snomed-mapping="MS"]');
    await waitFor(() => expect(occurrences()).toHaveLength(2));
    expect(occurrences()[0]).toHaveAttribute('title', 'Multiple sclerosis (SNOMED CT 123)');
    expect(container.querySelectorAll('.ProseMirror [data-snomed-mapping]')).toHaveLength(3);
    fireEvent.mouseMove(occurrences()[0]);
    expect(screen.getByRole('link', { name: /SNOMED: Multiple sclerosis/i })).toHaveAttribute('href', '/studio/concept/123');
    fireEvent.click(screen.getByRole('button', { name: 'Remove mapping' }));
    expect(occurrences()).toHaveLength(0);
    expect(container.querySelectorAll('.ProseMirror [data-snomed-mapping]')).toHaveLength(1);
    expect(fireEvent.keyDown(container.querySelector('.ProseMirror')!, { key: 's', metaKey: true })).toBe(false);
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
    render(<Editor initialContent={authorMarkdown} filePath="editorial/hypertension.md" isEditor isAuthor currentUser={mockCurrentUser} />);
    fireEvent.click(await screen.findByRole('button', { name: 'Metadata' }));
    const input = screen.getByLabelText('SNOMED Concept ID');
    fireEvent.click(screen.getByTitle('Auto-suggest SNOMED ID based on Title'));
    const second = await screen.findByRole('button', { name: /Second \(procedure\)/ });
    expect(input).toHaveValue('38341003');
    fireEvent.click(second);
    expect(input).toHaveValue('456');
    expect(second).not.toBeInTheDocument();
  });

  it.each(['', '\n'])('edits and saves the exact Markdown body with separator %j', async separator => {
    const body = '# Heading\n\nA **bold** claim [@ref-2026].\n\n<!-- Keep this comment. -->\n';
    const source = stringifyArticleDocument(separator + body, {
      title: 'Draft', review_status: 'drafting', active_author: mockCurrentUser.id, references: [{ id: 'ref-2026', text: 'Reference text' }], snomed_links: { hypertension: '38341003' },
    });
    render(<Editor initialContent={source} filePath="editorial/test.md" isEditor isAuthor currentUser={mockCurrentUser} />);
    const toggle = screen.getByRole('button', { name: 'Markdown' });
    fireEvent.click(toggle);
    expect(toggle).toHaveAttribute('aria-pressed', 'true');
    expect(screen.getByRole('complementary', { name: 'Article details' })).toBeVisible();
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
    const reopenedRaw = screen.getByLabelText('Article Markdown');
    expect(EditorView.findFromDOM(reopenedRaw)!.state.doc.toString()).toBe(edited);
    expect(fireEvent.keyDown(reopenedRaw, { key: 's', ctrlKey: true, repeat: true })).toBe(false);
    expect(githubActions.saveMarkdownFile).not.toHaveBeenCalled();
    expect(fireEvent.keyDown(reopenedRaw, { key: 's', ctrlKey: true })).toBe(false);
    await waitFor(() => expect(githubActions.saveMarkdownFile).toHaveBeenCalledTimes(1));
    const saved = parseArticleDocument(jest.mocked(githubActions.saveMarkdownFile).mock.calls[0][1]);
    expect(saved.content).toBe(separator + edited);
    expect(EditorView.findFromDOM(screen.getByLabelText('Article Markdown'))!.state.doc.toString()).toBe(edited);
    expect(saved.data.references).toEqual([{ id: 'ref-2026', text: 'Reference text' }]);
    expect(saved.data.snomed_links).toEqual({ hypertension: '38341003' });
    expect(saved.data.title).toBe('Draft');
  });

  it('validates citations in the raw source and respects read-only roles', async () => {
    const { unmount } = render(<Editor initialContent={authorMarkdown} filePath="editorial/test.md" isEditor isAuthor currentUser={mockCurrentUser} />);
    fireEvent.click(screen.getByRole('button', { name: 'Markdown' }));
    const view = EditorView.findFromDOM(screen.getByLabelText('Article Markdown'))!;
    act(() => view.dispatch({ changes: { from: view.state.doc.length, insert: '\nMissing [@unknown].\n' } }));
    fireEvent.click(screen.getByRole('button', { name: /save to github/i }));
    expect(await screen.findByRole('alert')).toHaveTextContent('Missing reference: unknown.');
    expect(githubActions.saveMarkdownFile).not.toHaveBeenCalled();
    unmount();

    render(<Editor initialContent={authorMarkdown} filePath="editorial/test.md" isStudentReviewer currentUser="user_student" />);
    fireEvent.click(screen.getByRole('button', { name: 'Markdown' }));
    const raw = screen.getByLabelText('Article Markdown');
    expect(raw).toHaveAttribute('contenteditable', 'false');
    expect(EditorView.findFromDOM(raw)!.state.facet(EditorState.readOnly)).toBe(true);
    expect(screen.getByRole('button', { name: 'Advanced Markdown' })).toBeDisabled();
    fireEvent.keyDown(raw, { key: 's', ctrlKey: true });
    expect(githubActions.saveMarkdownFile).not.toHaveBeenCalled();
  });

  it('applies editor YAML to the working article and restores the sidebar and body editor', async () => {
    const metadata = {
      title: 'Draft', review_status: 'drafting', active_author: mockCurrentUser.id, snomed_id: '123',
      authors: ['user_author'], review_history: [], custom: 'preserved',
      references: [{ id: 'ref-2026', text: 'Reference text' }],
    };
    const body = 'Body text. [@ref-2026]\n';
    render(<Editor initialContent={stringifyArticleDocument(body, metadata)} filePath="editorial/test.md" isEditor isAuthor currentUser={mockCurrentUser} />);
    expect(screen.queryByRole('button', { name: 'Advanced Markdown' })).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Markdown' }));
    const advanced = screen.getByRole('button', { name: 'Advanced Markdown' });
    const view = EditorView.findFromDOM(screen.getByLabelText('Article Markdown'))!;
    fireEvent.click(advanced);
    expect(advanced).toHaveAttribute('aria-pressed', 'true');
    expect(screen.queryByRole('button', { name: /article details/ })).not.toBeInTheDocument();
    expect(screen.queryByRole('complementary', { name: 'Article details' })).not.toBeInTheDocument();
    const yaml = screen.getByLabelText('Editable frontmatter (YAML)') as HTMLTextAreaElement;
    expect(yaml.value).toContain(`active_author: ${mockCurrentUser.id}`);
    expect(yaml.value).toContain("snomed_id: '123'");
    expect(yaml.value).not.toMatch(/review_history|custom|references/);
    const original = yaml.value;
    const apply = screen.getByRole('button', { name: 'Apply metadata' });
    fireEvent.change(yaml, { target: { value: original + '\nabstract: [' } });
    fireEvent.click(apply);
    expect(screen.getByRole('alert')).toBeVisible();
    expect(screen.getByRole('button', { name: 'Save to GitHub' })).toBeDisabled();

    fireEvent.change(yaml, { target: { value: original.replace('title: Draft', 'title: Revised') + '\nassigned_editor: user_editor' } });
    fireEvent.click(apply);
    fireEvent.click(advanced);
    expect(screen.getByRole('complementary', { name: 'Article details' })).toBeVisible();
    expect(screen.getByLabelText('Title')).toHaveValue('Revised');
    expect(EditorView.findFromDOM(screen.getByLabelText('Article Markdown'))).toBe(view);
    fireEvent.click(screen.getByRole('button', { name: 'Save to GitHub' }));
    await waitFor(() => expect(githubActions.saveMarkdownFile).toHaveBeenCalledTimes(1));
    const saved = parseArticleDocument(jest.mocked(githubActions.saveMarkdownFile).mock.calls[0][1]);
    expect(saved.data).toMatchObject({ ...metadata, title: 'Revised', assigned_editor: 'user_editor' });
    expect(saved.content).toBe(body);
  });

  it('rejects assignment and restricted workflow changes by the active author in Advanced Markdown', () => {
    const author = { ...mockCurrentUser, id: 'user_author', role: 'author' };
    const source = stringifyArticleDocument('Body text.\n', {
      title: 'Draft', review_status: 'drafting', active_author: author.id,
    });
    render(<Editor initialContent={source} filePath="editorial/test.md" isAuthor currentUser={author} />);
    fireEvent.click(screen.getByRole('button', { name: 'Markdown' }));
    fireEvent.click(screen.getByRole('button', { name: 'Advanced Markdown' }));
    const yaml = screen.getByLabelText('Editable frontmatter (YAML)') as HTMLTextAreaElement;
    const original = yaml.value;
    expect(original).not.toContain('active_author');
    const apply = screen.getByRole('button', { name: 'Apply metadata' });
    fireEvent.change(yaml, { target: { value: original + '\nactive_author: user_other' } });
    fireEvent.click(apply);
    expect(screen.getByRole('alert')).toHaveTextContent('You cannot edit "active_author"');
    fireEvent.change(yaml, { target: { value: original + '\nreview_status: published' } });
    fireEvent.click(apply);
    expect(screen.getByRole('alert')).toHaveTextContent('You cannot edit "review_status"');
    fireEvent.click(screen.getByRole('button', { name: 'Discard YAML edits' }));
    expect(yaml).toHaveValue(original);
  });

  it('inserts citations from the Markdown sidebar into the live source', () => {
    const source = stringifyArticleDocument('One claim.\n', {
      title: 'Draft', review_status: 'drafting', active_author: mockCurrentUser.id, references: [{ id: 'ref-2026', text: 'Reference text' }],
    });
    render(<Editor initialContent={source} filePath="editorial/test.md" isEditor isAuthor currentUser={mockCurrentUser} />);
    fireEvent.click(screen.getByRole('button', { name: 'Markdown' }));
    const view = EditorView.findFromDOM(screen.getByLabelText('Article Markdown'))!;
    act(() => view.dispatch({ selection: { anchor: 'One claim'.length } }));
    const details = within(screen.getByRole('complementary', { name: 'Article details' }));
    fireEvent.click(details.getByRole('button', { name: 'References' }));
    fireEvent.click(details.getByRole('checkbox', { name: /ref-2026/ }));
    fireEvent.click(details.getByRole('button', { name: 'Insert citation' }));
    expect(view.state.doc.toString()).toBe('One claim[@ref-2026].\n');
    expect(details.getByRole('button', { name: 'Delete ref-2026' })).toBeDisabled();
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
      render(<Editor initialContent={authorMarkdown} filePath="editorial/hypertension.md" isEditor isAuthor currentUser={mockCurrentUser} />);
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

});
