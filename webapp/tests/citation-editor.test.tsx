import '@testing-library/jest-dom';
import { Editor as TiptapEditor } from '@tiptap/core';
import StarterKit from '@tiptap/starter-kit';
import { Markdown, type MarkdownStorage } from 'tiptap-markdown';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import matter from 'gray-matter';
import { parseArticleDocument, stringifyArticleDocument } from '@/lib/article-document';
import { Citation, editorCitationGroups } from '@/components/cms/extensions/Citation';
import Editor from '@/components/cms/Editor';
import { saveMarkdownFile } from '@/app/actions/github';
import { autoLinkContent } from '@/app/actions/medical';

jest.mock('next/navigation', () => ({ useRouter: () => ({ push: jest.fn() }) }));
jest.mock('@/app/actions/github', () => ({ saveMarkdownFile: jest.fn(async (_path: string, content: string) => ({ success: true, content, sha: 'saved-sha' })), moveMarkdownFile: jest.fn() }));
jest.mock('@/app/actions/medical', () => ({ autoLinkContent: jest.fn(), getSnomedSuggestion: jest.fn() }));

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
    render(<Editor isEditor initialContent={source} filePath="webapp/content/docs/editorial/test.md" />);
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
    const alert = jest.spyOn(window, 'alert').mockImplementation(() => {});
    jest.mocked(autoLinkContent).mockResolvedValue({ body: 'Unexpected replacement', links: { Claim: '123 | Claim', Existing: '456 | Changed' } });
    const document = parseArticleDocument(source);
    render(<Editor isEditor initialContent={stringifyArticleDocument(document.content, { ...document.data, snomed_links: { Existing: '789 | Existing' } })} filePath="webapp/content/docs/editorial/test.md" />);
    fireEvent.click(await screen.findByRole('button', { name: /auto link/i }));
    await waitFor(() => expect(alert).toHaveBeenCalledWith(expect.stringContaining('Identified 2 medical terms')));
    fireEvent.click(screen.getByRole('button', { name: /save to github/i }));
    await waitFor(() => expect(saveMarkdownFile).toHaveBeenCalled());
    const saved = parseArticleDocument(jest.mocked(saveMarkdownFile).mock.calls[0][1]);
    expect(saved.data.snomed_links).toEqual({ Claim: '123 | Claim', Existing: '789 | Existing' });
    expect(saved.content).toContain('Claim [@b; @a]');
    expect(saved.content).not.toContain('Unexpected replacement');
    alert.mockRestore();
  });

  it('loads stored containers into the panels, never into TipTap or Auto Link input', async () => {
    const alert = jest.spyOn(window, 'alert').mockImplementation(() => {});
    const legacy = parseArticleDocument(source);
    const stored = stringifyArticleDocument(legacy.content, { ...legacy.data, snomed_links: { Claim: '123 | Claim' } });
    jest.mocked(autoLinkContent).mockResolvedValue({ body: '', links: {} });
    render(<Editor isEditor initialContent={stored} filePath="webapp/content/docs/editorial/test.md" />);
    await waitFor(() => expect(document.querySelector('[data-citation-ids]')).toBeInTheDocument());
    const richText = document.querySelector('.tiptap')!;
    expect(richText.textContent).not.toContain('First source');
    expect(richText.textContent).not.toContain('123 | Claim');
    expect(richText.querySelector('pre')).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'References' }));
    expect(screen.getByRole('button', { name: 'Delete a' })).toBeDisabled();
    fireEvent.click(screen.getByRole('button', { name: 'Metadata' }));
    expect(screen.getByText('SNOMED mappings (1)')).toBeInTheDocument();
    fireEvent.click(screen.getByText('SNOMED mappings (1)'));
    expect(screen.getByText('123 | Claim')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: /auto link/i }));
    await waitFor(() => expect(autoLinkContent).toHaveBeenCalled());
    const input = jest.mocked(autoLinkContent).mock.calls[0][0];
    expect(input).toContain('Claim');
    expect(input).not.toContain('thaioml-references');
    expect(input).not.toContain('123 | Claim');
    alert.mockRestore();
  });

  it('blocks saving a missing citation and locks reference controls during pitch', async () => {
    const view = render(<Editor isEditor initialContent={source.replace('[@b; @a]', '[@missing]')} filePath="webapp/content/docs/editorial/test.md" />);
    fireEvent.click(await screen.findByRole('button', { name: /save to github/i }));
    await waitFor(() => expect(screen.getByRole('alert')).toHaveTextContent('Missing reference: missing'));
    expect(saveMarkdownFile).not.toHaveBeenCalled();
    view.unmount();
    render(<Editor isEditor initialContent={source.replace('drafting', 'pitch')} filePath="webapp/content/docs/editorial/test.md" />);
    fireEvent.click(await screen.findByRole('button', { name: 'References' }));
    expect(screen.getByRole('button', { name: 'Add reference' })).toBeDisabled();
    expect(screen.getByLabelText('Reference ID')).toBeDisabled();
  });

  it('edits an existing citation through keyboard activation', async () => {
    render(<Editor isEditor initialContent={source} filePath="webapp/content/docs/editorial/test.md" />);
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
