import { chooseSelectOption } from './select-field-helpers';
import { noteEditor, setNoteText, source } from './citation-editor-fixtures';
import '@testing-library/jest-dom';
import { Editor as TiptapEditor } from '@tiptap/core';
import StarterKit from '@tiptap/starter-kit';
import { Markdown, type MarkdownStorage } from 'tiptap-markdown';
import { act, render, screen, fireEvent, waitFor, within } from '@testing-library/react';
import { EditorView } from '@codemirror/view';
import matter from 'gray-matter';
import { parseArticleDocument, stringifyArticleDocument } from '@/lib/article-document';
import { Citation, editorCitationGroups } from '@/components/cms/extensions/Citation';
import { ArticleInfo, validateArticleInfoRoundTrip } from '@/components/cms/extensions/ArticleInfo';
import { articleInfoMarkdown } from '@/lib/article-info';
import Editor from '@/components/cms/Editor';
import { saveMarkdownFile } from '@/app/actions/github';
import { getSnomedSuggestion } from '@/app/actions/medical';

describe('Citation editor integration', () => {
  it.each(['information', 'institution-dependent', 'additional-information', 'mnemonic'] as const)('preserves a %s marker across rich Markdown round trips', kind => {
    const explanation = 'Local "policy" & <limits> | apply.\n\n  Check locally.';
    const marker = articleInfoMarkdown(kind, explanation.replace(/\n/g, '\r\n'));
    expect(marker).toContain('apply.&#10;&#10;  Check locally.');
    const editor = new TiptapEditor({ extensions: [StarterKit, Markdown, ArticleInfo], content: `Claim ${marker}.` });
    expect(editor.getJSON().content?.[0].content?.[1]).toMatchObject({ type: 'articleInfo', attrs: { kind, explanation } });
    const saved = (editor.storage as unknown as { markdown: MarkdownStorage }).markdown.getMarkdown();
    expect(saved).toContain(marker);
    expect(() => validateArticleInfoRoundTrip(editor, saved)).not.toThrow();
    editor.destroy();
  });

  it('saves multiline information and mnemonic markers from their Studio controls', async () => {
    const explanation = 'Local *policies* may vary.\n\nCheck with your institution.';
    const memoryAid = 'First line\n\nSecond paragraph';
    render(<Editor isAuthor currentUser="user_writer" initialContent={source} filePath="editorial/test.md" />);
    const informationButton = await screen.findByRole('button', { name: 'Insert / edit information marker' });
    fireEvent.click(informationButton);
    const information = within(screen.getByRole('dialog', { name: 'Information' }));
    expect(information.getByRole('combobox', { name: 'Insert citation' })).toBeEnabled();
    const note = information.getByRole('textbox', { name: 'Note' });
    fireEvent.paste(note, { clipboardData: { getData: (type: string) => type === 'text/plain' ? explanation : '' } });
    expect(note.querySelector('em')).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Save marker' }));

    fireEvent.click(screen.getByRole('button', { name: 'Insert / edit mnemonic' }));
    expect(screen.getByRole('dialog', { name: 'Mnemonic' })).toBeInTheDocument();
    setNoteText(screen.getByRole('textbox', { name: 'Note' }), memoryAid);
    fireEvent.click(screen.getByRole('button', { name: 'Save marker' }));

    fireEvent.click(screen.getByRole('button', { name: /save to github/i }));
    await waitFor(() => expect(saveMarkdownFile).toHaveBeenCalledTimes(1));
    const saved = parseArticleDocument(jest.mocked(saveMarkdownFile).mock.calls[0][1]).content;
    expect(saved).toContain(articleInfoMarkdown('information', explanation));
    expect(saved).toContain(articleInfoMarkdown('mnemonic', memoryAid));
  });

  it.each([
    ['treatment', 'Insert / edit treatment marker', 'Treatment details', '[Drug](snomed:12345)', 4, ' ', true],
    ['mnemonic', 'Insert / edit mnemonic', 'Mnemonic', '`dose`', 4, ' ', true],
    ['information', 'Insert / edit information marker', 'Information', '**Drug**', 4, ' ', false],
    ['information', 'Insert / edit information marker', 'Information', 'Use ', 4, '', false],
    ['information', 'Insert / edit information marker', 'Information', '', 0, '', false],
  ] as const)('inserts a %s marker at the cursor with appropriate spacing (%#)', async (kind, action, label, before, offset, space, protectedText) => {
    const original = parseArticleDocument(source);
    const after = before && !before.endsWith(' ') ? ' as indicated.' : 'as indicated.';
    const stored = stringifyArticleDocument(`${before}${after}`, original.data);
    render(<Editor isAuthor currentUser="user_writer" initialContent={stored} filePath="editorial/test.md" />);
    const { editor } = document.querySelector('.tiptap') as HTMLElement & { editor: TiptapEditor };
    const button = screen.getByRole('button', { name: action });

    if (protectedText) {
      act(() => { editor.commands.setTextSelection(2); });
      expect(button).toBeDisabled();
    }
    act(() => { editor.commands.setTextSelection(1 + offset); });
    expect(button).toBeEnabled();
    fireEvent.click(button);
    const dialog = within(screen.getByRole('dialog', { name: label }));
    setNoteText(dialog.getByRole('textbox', { name: 'Note' }), 'Check locally.');
    await act(async () => { fireEvent.click(dialog.getByRole('button', { name: 'Save marker' })); });

    const saved = (editor.storage as unknown as { markdown: MarkdownStorage }).markdown.getMarkdown();
    expect(saved).toBe(`${before}${space}${articleInfoMarkdown(kind, 'Check locally.')}${after}`);
    expect(() => validateArticleInfoRoundTrip(editor, saved)).not.toThrow();
  });

  it.each([
    ['information', 'Insert / edit information marker', 'Information'],
    ['mnemonic', 'Insert / edit mnemonic', 'Mnemonic'],
    ['treatment', 'Insert / edit treatment marker', 'Treatment details'],
  ] as const)('inserts formatting, a SNOMED link and a citation into a %s marker', async (kind, action, label) => {
    jest.mocked(getSnomedSuggestion).mockResolvedValue({
      candidates: [{ id: '73211009', term: 'Diabetes mellitus', fsn: 'Diabetes mellitus (disorder)' }],
    });
    render(<Editor isAuthor currentUser="user_writer" initialContent={source} filePath="editorial/test.md" />);
    fireEvent.click(await screen.findByRole('button', { name: action }));
    const marker = within(screen.getByRole('dialog', { name: label }));
    const note = marker.getByRole('textbox', { name: 'Note' });
    const editor = noteEditor(note);
    setNoteText(note, 'Key term');
    act(() => { editor.commands.setTextSelection({ from: 1, to: 4 }); });
    fireEvent.click(marker.getByRole('button', { name: 'Bold' }));
    expect(note.querySelector('strong')).toHaveTextContent('Key');
    act(() => { editor.commands.setTextSelection({ from: 5, to: 9 }); });
    fireEvent.click(marker.getByRole('button', { name: 'Italic' }));
    expect(note.querySelector('em')).toHaveTextContent('term');
    act(() => {
      editor.commands.setTextSelection(9);
      editor.commands.insertContent({ type: 'hardBreak' });
    });
    fireEvent.click(marker.getByRole('button', { name: 'Insert / Edit Link' }));
    const terminology = within(await screen.findByRole('dialog', { name: 'Insert Link' }));
    fireEvent.change(terminology.getByLabelText('Medical term or SNOMED CT ID'), { target: { value: 'Diabetes' } });
    fireEvent.click(terminology.getByRole('button', { name: 'Search' }));
    await waitFor(() => expect(terminology.getByRole('button', { name: 'Insert link' })).toBeEnabled());
    fireEvent.click(terminology.getByRole('button', { name: 'Insert link' }));
    expect(within(note).getByText('Diabetes mellitus')).toHaveAttribute('href', 'snomed:73211009');
    chooseSelectOption(marker.getByRole('combobox', { name: 'Insert citation' }), /^b ·/);
    expect(await within(note).findByText('[1]')).toBeInTheDocument();
    await waitFor(() => expect(note).toHaveFocus());
    await act(async () => { fireEvent.click(marker.getByRole('button', { name: 'Save marker' })); });
    fireEvent.click(screen.getByRole('button', { name: /save to github/i }));
    await waitFor(() => expect(saveMarkdownFile).toHaveBeenCalledTimes(1));
    const saved = parseArticleDocument(jest.mocked(saveMarkdownFile).mock.calls[0][1]).content;
    expect(saved).toContain(articleInfoMarkdown(kind, '**Key** *term*\n[Diabetes mellitus](snomed:73211009)[@b]', 'markdown'));

    fireEvent.click(screen.getByRole('button', { name: label }));
    const reopened = within(screen.getByRole('dialog', { name: label })).getByRole('textbox', { name: 'Note' });
    expect(reopened.querySelector('strong')).toHaveTextContent('Key');
    expect(reopened.querySelector('em')).toHaveTextContent('term');
    expect(within(reopened).getByText('Diabetes mellitus')).toHaveAttribute('href', 'snomed:73211009');
    expect(await within(reopened).findByText('[1]')).toBeInTheDocument();
  });

  it('prefills the SNOMED link dialog from note text and edits or removes the existing link', async () => {
    jest.mocked(getSnomedSuggestion)
      .mockResolvedValueOnce({ candidates: [{ id: '73211009', term: 'Diabetes mellitus', fsn: 'Diabetes mellitus (disorder)' }] })
      .mockResolvedValueOnce({ candidates: [{ id: '44054006', term: 'Type 2 diabetes mellitus', fsn: 'Type 2 diabetes mellitus (disorder)' }] });
    render(<Editor isAuthor currentUser="user_writer" initialContent={source} filePath="editorial/test.md" />);
    fireEvent.click(screen.getByRole('button', { name: 'Insert / edit information marker' }));
    const marker = within(screen.getByRole('dialog', { name: 'Information' }));
    const note = marker.getByRole('textbox', { name: 'Note' });
    const editor = noteEditor(note);
    setNoteText(note, 'Check diabetes.');
    act(() => { editor.commands.setTextSelection({ from: 7, to: 15 }); });
    const linkButton = marker.getByRole('button', { name: 'Insert / Edit Link' });
    fireEvent.click(linkButton);
    const insert = within(screen.getByRole('dialog', { name: 'Insert Link' }));
    expect(insert.getByLabelText('Medical term or SNOMED CT ID')).toHaveValue('diabetes');
    fireEvent.click(insert.getByRole('button', { name: 'Search' }));
    await insert.findByRole('button', { name: 'Diabetes mellitus Diabetes mellitus (disorder) SNOMED CT 73211009' });
    fireEvent.click(insert.getByRole('button', { name: 'Insert link' }));
    expect(note.querySelector('a')).toHaveTextContent('diabetes');
    expect(note.querySelector('a')).toHaveAttribute('href', 'snomed:73211009');

    act(() => { editor.commands.setTextSelection(9); });
    fireEvent.click(linkButton);
    const edit = within(screen.getByRole('dialog', { name: 'Edit Link' }));
    expect(edit.getByText(/Current concept/)).toHaveTextContent('73211009');
    fireEvent.change(edit.getByLabelText('Medical term or SNOMED CT ID'), { target: { value: 'Type 2 diabetes' } });
    fireEvent.click(edit.getByRole('button', { name: 'Search' }));
    await waitFor(() => expect(edit.getByRole('button', { name: 'Save link' })).toBeEnabled());
    fireEvent.click(edit.getByRole('button', { name: 'Save link' }));
    expect(note.querySelector('a')).toHaveAttribute('href', 'snomed:44054006');

    act(() => { editor.commands.setTextSelection(9); });
    fireEvent.click(linkButton);
    fireEvent.click(within(screen.getByRole('dialog', { name: 'Edit Link' })).getByRole('button', { name: 'Remove link' }));
    expect(note).toHaveTextContent('Check diabetes.');
    expect(note.querySelector('a')).toBeNull();
  });

  it('renders article-wide SNOMED links in marker notes without storing them as inline links', async () => {
    const explanation = '**Metformin** and `Metformin` [Metformin](snomed:12345).';
    const original = parseArticleDocument(source);
    const snomed_links = { metformin: { target: '372567009 | Metformin', matchCase: false } };
    const stored = stringifyArticleDocument(`Claim ${articleInfoMarkdown('information', explanation, 'markdown')}.`, {
      ...original.data, snomed_links,
    });
    render(<Editor isAuthor currentUser="user_writer" initialContent={stored} filePath="editorial/test.md" />);
    fireEvent.click(screen.getByRole('button', { name: 'Information' }));
    const marker = within(screen.getByRole('dialog', { name: 'Information' }));
    const note = marker.getByRole('textbox', { name: 'Note' });
    const mapped = () => note.querySelectorAll('[data-snomed-mapping]');
    expect(mapped()).toHaveLength(1);
    expect(mapped()[0]).toHaveTextContent('Metformin');
    expect(mapped()[0]).toHaveAttribute('data-snomed-id', '372567009');
    expect(note.querySelector('a')).toHaveAttribute('href', 'snomed:12345');
    fireEvent.mouseMove(mapped()[0]);
    expect(marker.getByRole('link', { name: /SNOMED:.*Metformin/ })).toHaveAttribute('href', '/studio/concept/372567009');

    const edited = `${explanation} Continue metformin.`;
    setNoteText(note, edited, 'markdown');
    expect(mapped()).toHaveLength(2);
    await act(async () => { fireEvent.click(marker.getByRole('button', { name: 'Save marker' })); });
    fireEvent.click(screen.getByRole('button', { name: /save to github/i }));
    await waitFor(() => expect(saveMarkdownFile).toHaveBeenCalledTimes(1));
    const saved = parseArticleDocument(jest.mocked(saveMarkdownFile).mock.calls[0][1]);
    expect(saved.content).toContain(articleInfoMarkdown('information', edited, 'markdown'));
    expect(saved.data.snomed_links).toEqual(snomed_links);
  });

  it('edits an existing institution-dependent note through the Information control', async () => {
    const legacy = articleInfoMarkdown('institution-dependent', 'Local policies may vary.');
    const original = parseArticleDocument(source);
    const stored = stringifyArticleDocument(`${original.content.trimEnd()}\n\nClaim ${legacy}.`, original.data);
    render(<Editor isAuthor currentUser="user_writer" initialContent={stored} filePath="editorial/test.md" />);
    const button = await screen.findByRole('button', { name: 'Insert / edit information marker' });
    const dom = document.querySelector('.tiptap') as HTMLElement & { editor: TiptapEditor };
    act(() => {
      dom.editor.state.doc.descendants((node, position) => {
        if (node.type.name === 'articleInfo') dom.editor.commands.setNodeSelection(position);
      });
    });
    fireEvent.click(button);
    const explanation = screen.getByRole('textbox', { name: 'Note' });
    expect(explanation).toHaveTextContent('Local policies may vary.');
    setNoteText(explanation, 'Follow the local policy.');
    fireEvent.click(screen.getByRole('button', { name: 'Save marker' }));

    fireEvent.click(screen.getByRole('button', { name: 'Markdown' }));
    const view = EditorView.findFromDOM(screen.getByLabelText('Article Markdown'))!;
    expect(view.state.doc.toString()).toContain(articleInfoMarkdown('information', 'Follow the local policy.'));
    expect(view.state.doc.toString()).not.toContain(legacy);
  });

  it('opens the clicked information marker and focused mnemonic for editing', async () => {
    const first = articleInfoMarkdown('information', 'First note.');
    const second = articleInfoMarkdown('additional-information', 'Second note.');
    const mnemonic = articleInfoMarkdown('mnemonic', 'Original memory aid.');
    const original = parseArticleDocument(source);
    const stored = stringifyArticleDocument(`Claim ${first} then **note ${second} here** and ${mnemonic}.`, original.data);
    render(<Editor isAuthor currentUser="user_writer" initialContent={stored} filePath="editorial/test.md" />);

    const markers = await screen.findAllByRole('button', { name: 'Information' });
    fireEvent.click(markers[1]);
    const information = within(screen.getByRole('dialog', { name: 'Information' }));
    const explanation = information.getByRole('textbox', { name: 'Note' });
    expect(explanation).toHaveTextContent('Second note.');
    await waitFor(() => expect(explanation).toHaveFocus());
    setNoteText(explanation, 'Updated note.');
    fireEvent.click(information.getByRole('button', { name: 'Save marker' }));

    const mnemonicMarker = screen.getByRole('button', { name: 'Mnemonic' });
    mnemonicMarker.focus();
    fireEvent.keyDown(mnemonicMarker, { key: 'Enter' });
    const memoryAid = within(screen.getByRole('dialog', { name: 'Mnemonic' }));
    expect(memoryAid.getByRole('textbox', { name: 'Note' })).toHaveTextContent('Original memory aid.');
    setNoteText(memoryAid.getByRole('textbox', { name: 'Note' }), 'Updated memory aid.');
    fireEvent.click(memoryAid.getByRole('button', { name: 'Save marker' }));

    fireEvent.click(screen.getByRole('button', { name: 'Markdown' }));
    const view = EditorView.findFromDOM(screen.getByLabelText('Article Markdown'))!;
    expect(view.state.doc.toString().trim()).toBe(
      `Claim ${first} then **note ${articleInfoMarkdown('information', 'Updated note.')} here** and ${articleInfoMarkdown('mnemonic', 'Updated memory aid.')}.`,
    );
  });

  it('previews unsaved Markdown and restores the source editor without changing its content', async () => {
    const original = parseArticleDocument(source);
    const stored = stringifyArticleDocument(original.content, { ...original.data, snomed_links: { Claim: '123 | Clinical claim' } });
    render(<Editor isAuthor currentUser="user_writer" initialContent={stored} filePath="editorial/test.md" />);
    fireEvent.click(screen.getByRole('button', { name: 'Markdown' }));
    const view = EditorView.findFromDOM(screen.getByLabelText('Article Markdown'))!;
    fireEvent.change(screen.getByLabelText('Article heading'), { target: { value: 'Draft preview' } });
    const revised = original.content + '\n\n| A | B |\n| --- | --- |\n| 1 | 2 |\n\n<img src=x onerror=alert(1)>\n';
    act(() => view.dispatch({ changes: { from: 0, to: view.state.doc.length, insert: revised } }));
    fireEvent.click(screen.getByRole('button', { name: 'Preview' }));
    const article = await screen.findByRole('article', {}, { timeout: 10000 });
    expect(article.querySelector('h1')).toHaveTextContent('Draft preview');
    expect(article.querySelector('table')).toBeInTheDocument();
    expect(article.querySelector('sup a')).toHaveTextContent('1');
    expect(article.querySelector('a[data-reference-preview]')).toHaveAttribute('data-reference-preview', 'Second source');
    expect(article.querySelector('a[data-terminology-label]')).toHaveAttribute('data-terminology-label', 'Clinical claim');
    expect(article.querySelector('img')).toBeNull();
    expect(saveMarkdownFile).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole('button', { name: 'Back to editor' }));
    expect(screen.getByLabelText('Article Markdown')).toBeVisible();
    expect(view.state.doc.toString()).toBe(revised);
    expect(screen.queryByRole('article')).not.toBeInTheDocument();
  }, 15000);

  it('opens the reference form via /ref and cites the newly added reference via @id', async () => {
    render(<Editor isAuthor currentUser="user_writer" initialContent={source} filePath="editorial/test.md" />);
    await waitFor(() => expect(document.querySelector('.tiptap')).toBeInTheDocument());
    const dom = document.querySelector('.tiptap') as HTMLElement & { editor: TiptapEditor };
    const editor = dom.editor;
    act(() => { editor.commands.focus('end'); editor.commands.insertContent(' /ref'); });
    const add = await screen.findByRole('button', { name: 'Add reference' });
    fireEvent.click(add);
    const input = screen.getByLabelText('Reference ID');
    expect(input).toHaveFocus();
    expect(editor.getText()).not.toContain('/ref');
    fireEvent.change(input, { target: { value: 'ref-2026' } });
    fireEvent.change(screen.getByLabelText('New reference text'), { target: { value: 'New source' } });
    fireEvent.click(screen.getByRole('button', { name: 'Add reference' }));
    act(() => { editor.commands.focus('end'); editor.commands.insertContent(' @ref-2026'); });
    await screen.findByRole('button', { name: /@ref-2026/ });
    fireEvent.keyDown(dom, { key: 'Enter' });
    await waitFor(() => expect(editorCitationGroups(editor.state.doc)).toContainEqual(['ref-2026']));
    expect(editor.getText()).not.toContain('@ref-2026');
    fireEvent.click(screen.getByRole('button', { name: /save to github/i }));
    await waitFor(() => expect(saveMarkdownFile).toHaveBeenCalled());
    expect(parseArticleDocument(jest.mocked(saveMarkdownFile).mock.calls[0][1]).content).toContain('[@ref-2026]');
  });

  it('groups consecutive reference shortcuts without duplicates or crossing text boundaries', async () => {
    const documentData = parseArticleDocument(source).data;
    render(<Editor isAuthor currentUser="user_writer" initialContent={stringifyArticleDocument('Claim', documentData)} filePath="editorial/test.md" />);
    await waitFor(() => expect(document.querySelector('.tiptap')).toBeInTheDocument());
    const dom = document.querySelector('.tiptap') as HTMLElement & { editor: TiptapEditor };
    const editor = dom.editor;
    async function cite(prefix: string, id: string) {
      await act(async () => { editor.commands.focus('end'); editor.commands.insertContent(`${prefix}@${id}`); });
      const item = await screen.findByRole('button', { name: new RegExp(`^@${id} `) });
      await act(async () => { fireEvent.click(item); });
    }

    await cite(' ', 'b');
    await cite('  ', 'a');
    await cite('', 'b');
    expect(editorCitationGroups(editor.state.doc)).toEqual([['b', 'a']]);
    expect(dom.querySelector('[data-citation-label]')).toHaveAttribute('data-citation-label', '[1, 2]');

    await cite('. Another claim ', 'a');
    expect(editorCitationGroups(editor.state.doc)).toEqual([['b', 'a'], ['a']]);
    await act(async () => { editor.commands.focus('end'); editor.commands.splitBlock(); });
    await cite('', 'b');
    expect(editorCitationGroups(editor.state.doc)).toEqual([['b', 'a'], ['a'], ['b']]);

    fireEvent.click(screen.getByRole('button', { name: /save to github/i }));
    await waitFor(() => expect(saveMarkdownFile).toHaveBeenCalled());
    const saved = parseArticleDocument(jest.mocked(saveMarkdownFile).mock.calls[0][1]).content;
    expect(saved).toContain('Claim [@b; @a]. Another claim [@a]');
  });

  it('round-trips citation atoms, escaped text and code and derives live numbers', () => {
    const editor = new TiptapEditor({ extensions: [StarterKit, Markdown, Citation], content: '- Claim [@b; @a]. Repeat [@b]. Literal \\[@literal] and `[@code]`.\n\n[@linked]\n\n[@linked]: https://example.org' });
    expect(editorCitationGroups(editor.state.doc)).toEqual([['b', 'a'], ['b']]);
    const markdown = (editor.storage as unknown as { markdown: MarkdownStorage }).markdown.getMarkdown();
    expect(markdown).toContain('[@b; @a]');
    editor.commands.setContent(markdown);
    expect(editorCitationGroups(editor.state.doc)).toEqual([['b', 'a'], ['b']]);
    expect(editor.view.dom.querySelector('[data-citation-label]')).toHaveAttribute('data-citation-label', '[1, 2]');
    editor.commands.setContent('Reordered [@a]. Then [@b; @a].');
    const reordered = editor.view.dom.querySelectorAll('[data-citation-label]')[1];
    expect(reordered).toHaveAttribute('data-citation-label', '[1, 2]');
    expect(reordered).toHaveAttribute('aria-label', 'Edit citation 1, 2');
    expect(reordered).toHaveAttribute('data-citation-ids', 'b;a');
    editor.destroy();
  });

  it('manages references, protects cited sources, inserts citations and preserves frontmatter on save', async () => {
    render(<Editor isAuthor currentUser="user_writer" initialContent={source} filePath="editorial/test.md" />);
    await waitFor(() => expect(document.querySelector('[data-citation-ids]')).toBeInTheDocument());
    fireEvent.click(screen.getByRole('button', { name: 'References' }));
    expect(screen.getByRole('button', { name: 'Delete a' })).toBeDisabled();
    fireEvent.change(screen.getByLabelText('Reference ID'), { target: { value: 'c' } });
    fireEvent.change(screen.getByLabelText('New reference text'), { target: { value: 'Third source' } });
    fireEvent.click(screen.getByRole('button', { name: 'Add reference' }));
    fireEvent.click(screen.getByRole('checkbox', { name: /c \(uncited\)/ }));
    fireEvent.click(screen.getByRole('button', { name: 'Insert citation' }));
    fireEvent.click(screen.getByRole('button', { name: /save to github/i }));
    await waitFor(() => expect(saveMarkdownFile).toHaveBeenCalled());
    const raw = jest.mocked(saveMarkdownFile).mock.calls[0][1];
    expect(matter(raw).data).not.toHaveProperty('references');
    const saved = parseArticleDocument(raw);
    expect(saved.data.references.map((entry: { id: string }) => entry.id)).toEqual(['a', 'b', 'c']);
    expect(saved.data.comments).toEqual([]);
    expect(saved.data.review_status).toBe('drafting');
    expect(saved.content).toContain('[@c]');
  });

  it('blocks saving a missing citation and locks reference controls during pitch', async () => {
    const view = render(<Editor isAuthor currentUser="user_writer" initialContent={source.replace('[@b; @a]', '[@missing]')} filePath="editorial/test.md" />);
    fireEvent.click(await screen.findByRole('button', { name: /save to github/i }));
    await waitFor(() => expect(screen.getByRole('alert')).toHaveTextContent('Missing reference: missing'));
    expect(saveMarkdownFile).not.toHaveBeenCalled();
    view.unmount();
    render(<Editor isAuthor currentUser="user_writer" initialContent={source.replace('drafting', 'pitch')} filePath="editorial/test.md" />);
    fireEvent.click(await screen.findByRole('button', { name: 'References' }));
    expect(screen.getByRole('button', { name: 'Add reference' })).toBeDisabled();
    expect(screen.getByLabelText('Reference ID')).toBeDisabled();
  });

  it('edits an existing citation through keyboard activation', async () => {
    render(<Editor isAuthor currentUser="user_writer" initialContent={source} filePath="editorial/test.md" />);
    const citation = await screen.findByRole('button', { name: 'Edit citation 1, 2' });
    fireEvent.keyDown(citation, { key: 'Enter' });
    const update = await screen.findByRole('button', { name: 'Update citation' });
    fireEvent.click(screen.getByRole('checkbox', { name: /a$/ }));
    fireEvent.click(update);
    fireEvent.click(screen.getByRole('button', { name: /save to github/i }));
    await waitFor(() => expect(saveMarkdownFile).toHaveBeenCalled());
    const saved = jest.mocked(saveMarkdownFile).mock.calls[0][1];
    expect(saved).not.toContain('[@b; @a]');
    expect(saved).toContain('[@b]');
  });
});
