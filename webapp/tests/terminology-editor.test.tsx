import { source } from './citation-editor-fixtures';
import '@testing-library/jest-dom';
import { Editor as TiptapEditor } from '@tiptap/core';
import { act, render, screen, fireEvent, waitFor, within } from '@testing-library/react';
import { parseArticleDocument, stringifyArticleDocument } from '@/lib/article-document';
import Editor from '@/components/cms/Editor';
import { saveMarkdownFile } from '@/app/actions/github';
import { autoLinkContent, getSnomedSuggestion } from '@/app/actions/medical';

// Full editor interactions can exceed Jest's default timeout under parallel load.
jest.setTimeout(15_000);

describe('Terminology editor integration', () => {
  it('opens SNOMED search from /term and inserts a confirmed concept as a link', async () => {
    jest.mocked(getSnomedSuggestion).mockResolvedValue({
      candidates: [{ id: '38341003', term: 'Hypertension', fsn: 'Hypertension (disorder)' }],
    });
    render(<Editor isAuthor currentUser="user_writer" initialContent={source} filePath="editorial/test.md" />);
    await waitFor(() => expect(document.querySelector('.tiptap')).toBeInTheDocument());
    const dom = document.querySelector('.tiptap') as HTMLElement & { editor: TiptapEditor };
    act(() => { dom.editor.commands.focus('end'); dom.editor.commands.insertContent(' /term'); });
    fireEvent.click(await screen.findByRole('button', { name: 'Term Search' }));
    const input = screen.getByLabelText('Medical term or SNOMED CT ID');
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

  it('saves auto-link mappings while preserving existing terminology and citation content', async () => {
    jest.mocked(autoLinkContent).mockResolvedValue({ body: 'Unexpected replacement', links: { Claim: '123 | Claim', Existing: '456 | Changed' } });
    const document = parseArticleDocument(source);
    render(<Editor isAuthor currentUser="user_writer" initialContent={stringifyArticleDocument(document.content, { ...document.data, snomed_links: { Existing: '789 | Existing' } })} filePath="editorial/test.md" />);
    fireEvent.click(await screen.findByText('Medical term links (1)'));
    fireEvent.click(within(screen.getByRole('complementary', { name: 'Article details' })).getByRole('button', { name: /auto link/i }));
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
    render(<Editor isAuthor currentUser="user_writer" initialContent={stored} filePath="editorial/test.md" />);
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
    render(<Editor isAuthor currentUser="user_writer" initialContent={stored} filePath="editorial/test.md" />);
    fireEvent.click(screen.getByRole('button', { name: 'Remove synonym Old' }));
    fireEvent.change(screen.getByLabelText('Synonyms and abbreviations'), { target: { value: 'NEW' } });
    fireEvent.click(screen.getByRole('button', { name: 'Add synonym' }));
    fireEvent.click(screen.getByText('Medical term links (2)'));
    fireEvent.click(screen.getByRole('button', { name: 'Remove mapping Repeat' }));
    fireEvent.click(screen.getByRole('button', { name: 'Correct mapping Claim' }));
    fireEvent.change(screen.getByLabelText('Medical term or SNOMED CT ID'), { target: { value: 'Correct term' } });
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
    render(<Editor isAuthor currentUser="user_writer" initialContent={stored} filePath="editorial/test.md" />);
    const dom = document.querySelector('.tiptap') as HTMLElement & { editor: TiptapEditor };
    fireEvent.click(screen.getByText('Medical term links (1)'));
    fireEvent.click(screen.getByRole('button', { name: 'Add link to all occurrences' }));
    fireEvent.change(screen.getByLabelText('Text to link'), { target: { value: 'MS' } });
    expect(screen.getByLabelText('Medical term or SNOMED CT ID')).toHaveValue('MS');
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
    fireEvent.click(screen.getByTitle(/^Insert \/ Edit Link/));
    expect(screen.getByRole('tab', { name: 'SNOMED CT', selected: true })).toBeInTheDocument();
    expect(screen.getByRole('checkbox', { name: 'Link all occurrences' })).toBeChecked();
    expect(screen.getByLabelText('Text to link')).toHaveValue('drug');
    expect(screen.getByLabelText('Medical term or SNOMED CT ID')).toHaveValue('drug');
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

  it('keeps tab inputs and applies links to the original selection', async () => {
    const stored = stringifyArticleDocument('Claim drug drug.', parseArticleDocument(source).data);
    const conceptId = '123456789012345678';
    jest.mocked(getSnomedSuggestion).mockResolvedValue({
      candidates: [{ id: conceptId, term: 'Drug', fsn: 'Drug (substance)' }],
    });
    render(<Editor isAuthor currentUser="user_writer" initialContent={stored} filePath="editorial/test.md" />);
    const dom = await waitFor(() => {
      const element = document.querySelector('.tiptap') as HTMLElement & { editor: TiptapEditor };
      expect(element).toBeInTheDocument();
      return element;
    });
    act(() => { dom.editor.commands.setTextSelection({ from: 1, to: 6 }); });
    const title = screen.getByLabelText('Article heading');
    title.focus();
    expect(fireEvent.keyDown(title, { key: 'k', ctrlKey: true })).toBe(true);
    dom.focus();
    expect(fireEvent.keyDown(dom, { key: 'k', ctrlKey: true, isComposing: true })).toBe(true);
    expect(fireEvent.keyDown(dom, { key: 'k', ctrlKey: true })).toBe(false);
    const dialog = screen.getByRole('dialog', { name: 'Insert Link' });
    fireEvent.change(within(dialog).getByLabelText('Medical term or SNOMED CT ID'), { target: { value: 'Hypertension' } });

    const externalTab = within(dialog).getByRole('tab', { name: 'External link' });
    const snomedTab = within(dialog).getByRole('tab', { name: 'SNOMED CT' });
    fireEvent.mouseDown(externalTab, { button: 0 });
    expect(externalTab).toHaveAttribute('aria-selected', 'true');
    expect(within(dialog).queryByRole('checkbox', { name: 'Link all occurrences' })).toBeNull();
    const url = within(dialog).getByRole('textbox', { name: 'Destination URL' });
    fireEvent.change(url, { target: { value: 'example.com' } });

    fireEvent.mouseDown(snomedTab, { button: 0 });
    expect(within(dialog).getByLabelText('Medical term or SNOMED CT ID')).toHaveValue('Hypertension');
    fireEvent.mouseDown(externalTab, { button: 0 });
    expect(url).toHaveValue('example.com');
    fireEvent.click(within(dialog).getByRole('button', { name: 'Insert link' }));
    expect(dom.querySelector('a[href="https://example.com"]')).toHaveTextContent('Claim');
    expect(screen.queryByRole('dialog', { name: 'Insert Link' })).toBeNull();
    await waitFor(() => expect(dom).toHaveFocus());

    act(() => { dom.editor.commands.setTextSelection({ from: 7, to: 11 }); });
    fireEvent.click(screen.getByTitle(/^Insert \/ Edit Link/));
    fireEvent.click(screen.getByRole('checkbox', { name: 'Link all occurrences' }));
    const termInput = screen.getByLabelText('Medical term or SNOMED CT ID');
    expect(termInput).toHaveValue('drug');
    fireEvent.change(termInput, { target: { value: conceptId } });
    fireEvent.click(screen.getByRole('button', { name: 'Search' }));
    await screen.findByText(`SNOMED CT ${conceptId}`);
    expect(getSnomedSuggestion).toHaveBeenLastCalledWith(conceptId, 'database');
    fireEvent.click(screen.getByRole('button', { name: 'Insert link' }));
    const links = dom.querySelectorAll(`a[href="snomed:${conceptId}"]`);
    expect(links).toHaveLength(1);
    expect(links[0]).toHaveTextContent('drug');
    expect(dom.querySelector('[data-snomed-mapping]')).toBeNull();
  });
});
