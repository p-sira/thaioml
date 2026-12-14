import '@testing-library/jest-dom';
import { Editor as TiptapEditor } from '@tiptap/core';
import StarterKit from '@tiptap/starter-kit';
import { Markdown, type MarkdownStorage } from 'tiptap-markdown';
import { act, render, screen, fireEvent, waitFor } from '@testing-library/react';
import { EditorView } from '@codemirror/view';
import matter from 'gray-matter';
import { parseArticleDocument, stringifyArticleDocument } from '@/lib/article-document';
import { Citation, editorCitationGroups } from '@/components/cms/extensions/Citation';
import { ArticleInfo, validateArticleInfoRoundTrip } from '@/components/cms/extensions/ArticleInfo';
import { articleInfoMarkdown } from '@/lib/article-info';
import Editor from '@/components/cms/Editor';
import { saveMarkdownFile } from '@/app/actions/github';
import { autoLinkContent, getSnomedSuggestion } from '@/app/actions/medical';

jest.mock('next/navigation', () => ({ useRouter: () => ({ push: jest.fn() }) }));
jest.mock('@/app/actions/github', () => ({ saveMarkdownFile: jest.fn(async (_path: string, content: string) => ({ success: true, content, sha: 'saved-sha' })), moveMarkdownFile: jest.fn() }));
jest.mock('@/app/actions/medical', () => ({ autoLinkContent: jest.fn(), getSnomedSuggestion: jest.fn() }));
// jsdom does not calculate popup geometry; keep TipTap's real suggestion lifecycle.
jest.mock('@floating-ui/dom', () => ({
  ...jest.requireActual('@floating-ui/dom'),
  computePosition: async () => ({ x: 0, y: 0, placement: 'bottom-start', strategy: 'absolute' }),
  autoUpdate: (_reference: unknown, _floating: unknown, update: () => void) => { update(); return () => {}; },
}));

const source = stringifyArticleDocument('- Claim [@b; @a]. Repeat [@b].', {
  title: 'Test', review_status: 'drafting', references: [{ id: 'a', text: 'First source' }, { id: 'b', text: 'Second source' }], comments: [],
});

describe('Citation editor integration', () => {
  // jsdom has no layout engine; ProseMirror uses Range geometry when focusing.
  const rangeRects = Object.getOwnPropertyDescriptor(Range.prototype, 'getClientRects');
  const rangeBounds = Object.getOwnPropertyDescriptor(Range.prototype, 'getBoundingClientRect');
  beforeAll(() => {
    Object.defineProperty(Range.prototype, 'getClientRects', { configurable: true, value: () => [] });
    Object.defineProperty(Range.prototype, 'getBoundingClientRect', { configurable: true, value: () => new DOMRect() });
  });
  afterAll(() => {
    if (rangeRects) Object.defineProperty(Range.prototype, 'getClientRects', rangeRects);
    else Reflect.deleteProperty(Range.prototype, 'getClientRects');
    if (rangeBounds) Object.defineProperty(Range.prototype, 'getBoundingClientRect', rangeBounds);
    else Reflect.deleteProperty(Range.prototype, 'getBoundingClientRect');
  });
  beforeEach(() => jest.clearAllMocks());

  it('preserves an information marker across rich Markdown round trips', () => {
    const marker = articleInfoMarkdown('institution-dependent', 'Local "policy" & <limits> | apply.');
    const editor = new TiptapEditor({ extensions: [StarterKit, Markdown, ArticleInfo], content: `Claim ${marker}.` });
    expect(editor.getJSON().content?.[0].content?.[1]).toMatchObject({ type: 'articleInfo', attrs: { kind: 'institution-dependent', explanation: 'Local "policy" & <limits> | apply.' } });
    const saved = (editor.storage as unknown as { markdown: MarkdownStorage }).markdown.getMarkdown();
    expect(saved).toContain(marker);
    expect(() => validateArticleInfoRoundTrip(editor, saved)).not.toThrow();
    editor.destroy();
  });

  it('previews unsaved Markdown and restores the source editor without changing its content', async () => {
    const original = parseArticleDocument(source);
    const stored = stringifyArticleDocument(original.content, { ...original.data, snomed_links: { Claim: '123 | Clinical claim' } });
    render(<Editor isEditor initialContent={stored} filePath="editorial/test.md" />);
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
    render(<Editor isEditor initialContent={source} filePath="editorial/test.md" />);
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

  it('opens SNOMED search from /term and inserts a confirmed concept as a link', async () => {
    jest.mocked(getSnomedSuggestion).mockResolvedValue({
      candidates: [{ id: '38341003', term: 'Hypertension', fsn: 'Hypertension (disorder)' }],
    });
    render(<Editor isEditor initialContent={source} filePath="editorial/test.md" />);
    await waitFor(() => expect(document.querySelector('.tiptap')).toBeInTheDocument());
    const dom = document.querySelector('.tiptap') as HTMLElement & { editor: TiptapEditor };
    act(() => { dom.editor.commands.focus('end'); dom.editor.commands.insertContent(' /term'); });
    fireEvent.click(await screen.findByRole('button', { name: 'Term Search' }));
    const input = screen.getByLabelText('Medical term');
    fireEvent.change(input, { target: { value: 'hypertension' } });
    fireEvent.click(screen.getByRole('button', { name: 'Search' }));
    await screen.findByText('SNOMED CT 38341003');
    fireEvent.click(screen.getByRole('button', { name: 'Insert term' }));
    expect(dom.querySelector('a[href="snomed:38341003"]')).toHaveTextContent('Hypertension');
    expect(dom.textContent).not.toContain('/term');
    fireEvent.click(screen.getByText('Medical term links (1)'));
    expect(screen.getByText('Selected occurrences')).toBeInTheDocument();
    expect(screen.getByText('38341003')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: /save to github/i }));
    await waitFor(() => expect(saveMarkdownFile).toHaveBeenCalled());
    const saved = parseArticleDocument(jest.mocked(saveMarkdownFile).mock.calls[0][1]);
    expect(saved.content).toContain('[Hypertension](snomed:38341003)');
    expect(saved.data.snomed_links).toBeUndefined();
  });

  it('groups consecutive reference shortcuts without duplicates or crossing text boundaries', async () => {
    const documentData = parseArticleDocument(source).data;
    render(<Editor isEditor initialContent={stringifyArticleDocument('Claim', documentData)} filePath="editorial/test.md" />);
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
    expect(editor.view.dom.querySelectorAll('[data-citation-label]')[1]).toHaveAttribute('data-citation-label', '[2, 1]');
    editor.destroy();
  });

  it('manages references, protects cited sources, inserts citations and preserves frontmatter on save', async () => {
    render(<Editor isEditor initialContent={source} filePath="editorial/test.md" />);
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

  it('saves auto-link mappings while preserving existing terminology and citation content', async () => {
    jest.mocked(autoLinkContent).mockResolvedValue({ body: 'Unexpected replacement', links: { Claim: '123 | Claim', Existing: '456 | Changed' } });
    const document = parseArticleDocument(source);
    render(<Editor isEditor initialContent={stringifyArticleDocument(document.content, { ...document.data, snomed_links: { Existing: '789 | Existing' } })} filePath="editorial/test.md" />);
    fireEvent.click(await screen.findByRole('button', { name: /auto link/i }));
    expect(await screen.findByRole('alertdialog')).toHaveTextContent('Identified 2 medical terms');
    fireEvent.click(screen.getByRole('button', { name: 'OK' }));
    fireEvent.click(screen.getByRole('button', { name: /save to github/i }));
    await waitFor(() => expect(saveMarkdownFile).toHaveBeenCalled());
    const saved = parseArticleDocument(jest.mocked(saveMarkdownFile).mock.calls[0][1]);
    expect(saved.data.snomed_links).toEqual({ Claim: { target: '123 | Claim', matchCase: false }, Existing: '789 | Existing' });
    expect(saved.content).toContain('Claim [@b; @a]');
    expect(saved.content).not.toContain('Unexpected replacement');
  });

  it('loads stored containers into the panels, never into TipTap or Auto Link input', async () => {
    const legacy = parseArticleDocument(source);
    const stored = stringifyArticleDocument(legacy.content, { ...legacy.data, snomed_links: { Claim: '123 | Claim' } });
    jest.mocked(autoLinkContent).mockResolvedValue({ body: '', links: {} });
    render(<Editor isEditor initialContent={stored} filePath="editorial/test.md" />);
    await waitFor(() => expect(document.querySelector('[data-citation-ids]')).toBeInTheDocument());
    const richText = document.querySelector('.tiptap')!;
    expect(richText.textContent).not.toContain('First source');
    expect(richText.textContent).not.toContain('123 | Claim');
    expect(richText.querySelector('pre')).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'References' }));
    expect(screen.getByRole('button', { name: 'Delete a' })).toBeDisabled();
    fireEvent.click(screen.getByRole('button', { name: 'Metadata' }));
    expect(screen.getByText('Medical term links (1)')).toBeInTheDocument();
    fireEvent.click(screen.getByText('Medical term links (1)'));
    expect(screen.getByText('123 | Claim')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: /auto link/i }));
    await waitFor(() => expect(autoLinkContent).toHaveBeenCalled());
    const input = jest.mocked(autoLinkContent).mock.calls[0][0];
    expect(input).toContain('Claim');
    expect(input).not.toContain('thaioml-references');
    expect(input).not.toContain('123 | Claim');
    expect(await screen.findByRole('alertdialog')).toHaveTextContent('Identified 0 medical terms');
    fireEvent.click(screen.getByRole('button', { name: 'OK' }));
  });

  it('edits aliases and corrects or removes terminology mappings without changing the teaching body', async () => {
    const original = parseArticleDocument(source);
    const stored = stringifyArticleDocument(original.content, { ...original.data, synonyms: ['Old'], snomed_links: { Claim: '123 | Wrong', Repeat: '456 | Repeat' } });
    jest.mocked(getSnomedSuggestion).mockResolvedValue({ candidates: [{ id: '789', term: 'Correct term', fsn: 'Correct term (finding)' }] });
    render(<Editor isEditor initialContent={stored} filePath="editorial/test.md" />);
    fireEvent.click(screen.getByRole('button', { name: 'Remove synonym Old' }));
    fireEvent.change(screen.getByLabelText('Synonyms and abbreviations'), { target: { value: 'NEW' } });
    fireEvent.click(screen.getByRole('button', { name: 'Add synonym' }));
    fireEvent.click(screen.getByText('Medical term links (2)'));
    fireEvent.click(screen.getByRole('button', { name: 'Remove mapping Repeat' }));
    fireEvent.click(screen.getByRole('button', { name: 'Correct mapping Claim' }));
    fireEvent.change(screen.getByLabelText('Medical term'), { target: { value: 'Correct term' } });
    fireEvent.click(screen.getByRole('button', { name: 'Search' }));
    await waitFor(() => expect(screen.getByRole('button', { name: 'Save link' })).toBeEnabled());
    fireEvent.click(screen.getByRole('button', { name: 'Save link' }));
    fireEvent.click(screen.getByRole('button', { name: /save to github/i }));
    await waitFor(() => expect(saveMarkdownFile).toHaveBeenCalled());
    const saved = parseArticleDocument(jest.mocked(saveMarkdownFile).mock.calls[0][1]);
    expect(saved.data.synonyms).toEqual(['NEW']);
    expect(saved.data.snomed_links).toEqual({ Claim: '789 | Correct term' });
    expect(saved.content).toBe(original.content);
    expect(saved.data.references).toEqual(original.data.references);
  });

  it('adds links for all eligible occurrences from metadata and selected text without replacing explicit links', async () => {
    const body = 'MS, MS, ms, [MS](snomed:456), drug, Drug, DRUG.\n';
    const stored = stringifyArticleDocument(body, parseArticleDocument(source).data);
    jest.mocked(getSnomedSuggestion).mockResolvedValue({ candidates: [{ id: '123', term: 'Multiple sclerosis', fsn: 'Multiple sclerosis (disorder)' }] });
    render(<Editor isEditor initialContent={stored} filePath="editorial/test.md" />);
    const dom = document.querySelector('.tiptap') as HTMLElement & { editor: TiptapEditor };
    fireEvent.click(screen.getByText('Medical term links (1)'));
    fireEvent.click(screen.getByRole('button', { name: 'Add link to all occurrences' }));
    fireEvent.change(screen.getByLabelText('Text to link'), { target: { value: 'MS' } });
    expect(screen.getByLabelText('Medical term')).toHaveValue('MS');
    expect(screen.getByRole('checkbox', { name: 'Match case' })).toBeChecked();
    fireEvent.click(screen.getByRole('button', { name: 'Search' }));
    await waitFor(() => expect(screen.getByRole('button', { name: 'Save link' })).toBeEnabled());
    fireEvent.click(screen.getByRole('button', { name: 'Save link' }));
    expect(dom.querySelectorAll('[data-snomed-mapping="MS"]')).toHaveLength(2);
    expect(dom.querySelector('a[href="snomed:456"]')).toHaveTextContent('MS');

    fireEvent.click(screen.getByRole('button', { name: 'Add link to all occurrences' }));
    fireEvent.change(screen.getByLabelText('Text to link'), { target: { value: 'MS' } });
    expect(screen.getByRole('alert')).toHaveTextContent('A link already exists');
    fireEvent.click(screen.getByRole('button', { name: 'Search' }));
    await screen.findByText('SNOMED CT 123');
    expect(screen.getByRole('button', { name: 'Save link' })).toBeDisabled();
    fireEvent.click(screen.getByRole('button', { name: 'Cancel' }));

    const drugStart = dom.editor.state.doc.textContent.indexOf('drug') + 1;
    act(() => { dom.editor.commands.setTextSelection({ from: drugStart, to: drugStart + 4 }); });
    fireEvent.click(screen.getByTitle('Insert / Edit Link'));
    fireEvent.click(screen.getByRole('button', { name: 'Link all occurrences to a medical concept' }));
    expect(screen.getByLabelText('Text to link')).toHaveValue('drug');
    expect(screen.getByRole('checkbox', { name: 'Match case' })).not.toBeChecked();
    jest.mocked(getSnomedSuggestion).mockResolvedValue({ candidates: [{ id: '789', term: 'Drug', fsn: 'Drug (substance)' }] });
    fireEvent.click(screen.getByRole('button', { name: 'Search' }));
    await waitFor(() => expect(screen.getByRole('button', { name: 'Save link' })).toBeEnabled());
    fireEvent.click(screen.getByRole('button', { name: 'Save link' }));
    expect(Array.from(dom.querySelectorAll('[data-snomed-mapping="drug"]'), element => element.textContent)).toEqual(['drug', 'Drug', 'DRUG']);
    fireEvent.click(screen.getByRole('button', { name: 'Correct mapping drug' }));
    expect(screen.getByRole('checkbox', { name: 'Match case' })).not.toBeChecked();
    fireEvent.click(screen.getByRole('checkbox', { name: 'Match case' }));
    fireEvent.click(screen.getByRole('button', { name: 'Save link' }));
    expect(dom.querySelectorAll('[data-snomed-mapping="drug"]')).toHaveLength(1);
    fireEvent.click(screen.getByRole('button', { name: 'Correct mapping drug' }));
    fireEvent.click(screen.getByRole('checkbox', { name: 'Match case' }));
    fireEvent.click(screen.getByRole('button', { name: 'Save link' }));
    expect(dom.querySelectorAll('[data-snomed-mapping="drug"]')).toHaveLength(3);
    fireEvent.click(screen.getByRole('button', { name: /save to github/i }));
    await waitFor(() => expect(saveMarkdownFile).toHaveBeenCalled());
    const saved = parseArticleDocument(jest.mocked(saveMarkdownFile).mock.calls[0][1]);
    expect(saved.data.snomed_links).toEqual({ MS: '123 | Multiple sclerosis', drug: { target: '789 | Drug', matchCase: false } });
    expect(saved.content).toBe(body);
  });

  it('blocks saving a missing citation and locks reference controls during pitch', async () => {
    const view = render(<Editor isEditor initialContent={source.replace('[@b; @a]', '[@missing]')} filePath="editorial/test.md" />);
    fireEvent.click(await screen.findByRole('button', { name: /save to github/i }));
    await waitFor(() => expect(screen.getByRole('alert')).toHaveTextContent('Missing reference: missing'));
    expect(saveMarkdownFile).not.toHaveBeenCalled();
    view.unmount();
    render(<Editor isEditor initialContent={source.replace('drafting', 'pitch')} filePath="editorial/test.md" />);
    fireEvent.click(await screen.findByRole('button', { name: 'References' }));
    expect(screen.getByRole('button', { name: 'Add reference' })).toBeDisabled();
    expect(screen.getByLabelText('Reference ID')).toBeDisabled();
  });

  it('edits an existing citation through keyboard activation', async () => {
    render(<Editor isEditor initialContent={source} filePath="editorial/test.md" />);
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
