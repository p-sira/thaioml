import { setNoteText } from './citation-editor-fixtures';
import '@testing-library/jest-dom';
import { Editor as TiptapEditor } from '@tiptap/core';
import StarterKit from '@tiptap/starter-kit';
import { Markdown, type MarkdownStorage } from 'tiptap-markdown';
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { EditorView } from '@codemirror/view';
import Editor from '@/components/cms/Editor';
import { TreatmentDetailsMark, treatmentDetailsSnapshot, editorEvidenceGroups, validateTreatmentDetailsSource, validateTreatmentDetailsRoundTrip } from '@/components/cms/extensions/TreatmentDetails';
import { articleInfoMarkdown } from '@/lib/article-info';
import { treatmentDetailsMarkdownOpening } from '@/lib/treatment-details';
import { parseArticleDocument, stringifyArticleDocument } from '@/lib/article-document';
import { saveMarkdownFile } from '@/app/actions/github';

const details = { details: 'Dose: 5 mg\nUse with caution & monitor <limits> | "quoted".', referenceIds: ['a'] };
const mark = (text: string, value = details) => `${treatmentDetailsMarkdownOpening(value)}${text}</span>`;
const references = [{ id: 'a', text: 'First source' }, { id: 'b', text: 'Second source' }];
const article = (body: string) => stringifyArticleDocument(body, { title: 'Treatment', review_status: 'drafting', active_author: 'user_writer', references });
const editorDom = () => document.querySelector('.tiptap') as HTMLElement & { editor: TiptapEditor };
const dialog = () => screen.getByRole('dialog', { name: 'Treatment details' });
const markdown = (editor: TiptapEditor) => (editor.storage as unknown as { markdown: MarkdownStorage }).markdown.getMarkdown();

it('round-trips exact escaped details and nested formatting and links', () => {
  const source = `Start ${mark('**Drug** and [dose](snomed:12345)')} then Drug.`;
  const editor = new TiptapEditor({ extensions: [StarterKit.configure({ link: { protocols: ['snomed'] } }), Markdown, TreatmentDetailsMark], content: source });
  try {
    expect(editor.view.dom.querySelector('[data-treatment-details] strong')).toHaveTextContent('Drug');
    expect(editor.view.dom.querySelector('[data-treatment-details] a')).toHaveAttribute('href', 'snomed:12345');
    expect(treatmentDetailsSnapshot(editor.state.doc)).toEqual([{ from: 7, to: 20, text: 'Drug and dose', value: details }]);
    expect(markdown(editor)).toBe(source);
    expect(() => validateTreatmentDetailsRoundTrip(editor, source)).not.toThrow();
    expect(() => validateTreatmentDetailsRoundTrip(editor, 'Start **Drug** and [dose](snomed:12345) then Drug.')).toThrow('Treatment details cannot be saved');
  } finally { editor.destroy(); }
});

it('preserves literal entity spellings and backslashes in details while decoding selected Markdown text exactly once', () => {
  const value = { details: 'Literal &lt; &amp; &#10; \\* and <limit>\nNext line', referenceIds: ['a'] };
  const body = `Use ${mark('**Drug &amp; [dose](snomed:12345)**', value)}.`;
  const editor = new TiptapEditor({ extensions: [StarterKit.configure({ link: { protocols: ['snomed'] } }), Markdown, TreatmentDetailsMark], content: body });
  try {
    expect(treatmentDetailsSnapshot(editor.state.doc)[0]).toMatchObject({ text: 'Drug & dose', value });
    expect(() => validateTreatmentDetailsSource(editor, body, references, editor.state.doc)).not.toThrow();
    expect(() => validateTreatmentDetailsRoundTrip(editor, markdown(editor))).not.toThrow();
    expect(() => validateTreatmentDetailsRoundTrip(editor, body.replace('Drug &amp;', 'Changed &amp;'))).toThrow('Treatment details cannot be saved');
  } finally { editor.destroy(); }
});

it('saves a treatment marker with Ctrl+Enter and restores it without selected text or a citation', async () => {
  render(<Editor isAuthor currentUser="user_writer" initialContent={stringifyArticleDocument('Drug and **drug**.', { title: 'Treatment', review_status: 'drafting', active_author: 'user_writer' })} filePath="editorial/test.md" />);
  fireEvent.click(screen.getByRole('button', { name: 'Insert / edit treatment marker' }));
  const modal = within(dialog());
  const note = modal.getByRole('textbox', { name: 'Note' });
  fireEvent.keyDown(note, { key: 'Enter', ctrlKey: true });
  expect(dialog()).toBeInTheDocument();
  setNoteText(note, details.details);
  expect(modal.getByRole('button', { name: 'Save marker' })).toBeEnabled();
  expect(modal.getByRole('combobox', { name: 'Insert citation' })).toBeDisabled();
  await act(async () => { fireEvent.keyDown(note, { key: 'Enter', ctrlKey: true }); });
  const marker = articleInfoMarkdown('treatment', details.details);
  fireEvent.click(screen.getByRole('button', { name: 'Markdown' }));
  const raw = EditorView.findFromDOM(screen.getByLabelText('Article Markdown'))!;
  expect(raw.state.doc.toString()).toContain(marker);
  fireEvent.click(screen.getByRole('button', { name: 'Markdown' }));
  expect(editorDom().querySelector('[data-article-info="treatment"]')).toBeInTheDocument();
  fireEvent.click(screen.getByRole('button', { name: /save to github/i }));
  await waitFor(() => expect(saveMarkdownFile).toHaveBeenCalledTimes(1));
  expect(parseArticleDocument(jest.mocked(saveMarkdownFile).mock.calls[0][1]).content).toContain(marker);
});

it('upgrades one legacy occurrence, preserving its selected formatting and citation', async () => {
  render(<Editor isAuthor currentUser="user_writer" initialContent={article(`${mark('**Drug**')} then ${mark('**Drug**')}.`)} filePath="editorial/test.md" />);
  const editor = editorDom().editor;
  fireEvent.doubleClick(editorDom().querySelectorAll('[data-treatment-details]')[1].querySelector('strong')!);
  const note = within(dialog()).getByRole('textbox', { name: 'Note' });
  expect(await within(note).findByText('[1]')).toBeInTheDocument();
  setNoteText(note, 'Revised second\n[@a]', 'markdown');
  await act(async () => { fireEvent.click(within(dialog()).getByRole('button', { name: 'Save marker' })); });
  expect(markdown(editor)).toBe(`${mark('**Drug**')} then **Drug**${articleInfoMarkdown('treatment', 'Revised second\n[@a]', 'markdown')}.`);
  expect(editorEvidenceGroups(editor.state.doc)).toEqual([['a'], ['a']]);
  fireEvent.click(editorDom().querySelector('[data-article-info="treatment"]')!);
  await act(async () => { fireEvent.click(within(dialog()).getByRole('button', { name: 'Remove marker' })); });
  expect(markdown(editor)).toBe(`${mark('**Drug**')} then **Drug**.`);
});

it('inserts a new treatment marker at the end of a legacy annotation', async () => {
  const legacy = mark('Drug', { details: 'Original note.', referenceIds: ['a'] });
  render(<Editor isAuthor currentUser="user_writer" initialContent={article(`${legacy}.`)} filePath="editorial/test.md" />);
  const editor = editorDom().editor;
  const button = screen.getByRole('button', { name: 'Insert / edit treatment marker' });
  act(() => { editor.commands.setTextSelection(2); });
  fireEvent.click(button);
  await waitFor(() => expect(within(dialog()).getByRole('textbox', { name: 'Note' })).toHaveTextContent('Original note.[1]'));
  fireEvent.click(within(dialog()).getByRole('button', { name: 'Cancel' }));

  act(() => { editor.commands.setTextSelection(5); });
  fireEvent.click(button);
  const note = within(dialog()).getByRole('textbox', { name: 'Note' });
  expect(note).not.toHaveTextContent(/\S/);
  setNoteText(note, 'Additional details.');
  await act(async () => { fireEvent.click(within(dialog()).getByRole('button', { name: 'Save marker' })); });
  expect(markdown(editor)).toBe(`${legacy} ${articleInfoMarkdown('treatment', 'Additional details.')}.`);
});

it('imports complete raw Markdown with treatment details and its new reference', async () => {
  render(<Editor isAuthor currentUser="user_writer" initialContent={article('Original article.')} filePath="editorial/test.md" />);
  const imported = { details: 'Imported dose\nFollow up', referenceIds: ['new-guideline'] };
  const source = stringifyArticleDocument(`Use ${mark('[Drug](snomed:12345)', imported)}.`, { title: 'Imported article', review_status: 'drafting', active_author: 'user_writer', references: [{ id: 'new-guideline', text: 'Imported source' }] });
  fireEvent.click(screen.getByRole('button', { name: 'Article actions' }));
  fireEvent.click(screen.getByRole('button', { name: 'Import Markdown' }));
  fireEvent.change(screen.getByLabelText('Complete article Markdown'), { target: { value: source } });
  fireEvent.click(screen.getByRole('button', { name: 'Import into editor' }));
  expect(treatmentDetailsSnapshot(editorDom().editor.state.doc)[0].value).toEqual(imported);
  expect(editorDom().querySelector('[data-treatment-details] a')).toHaveAttribute('href', 'snomed:12345');
  fireEvent.doubleClick(editorDom().querySelector('[data-treatment-details] a')!);
  await waitFor(() => expect(within(dialog()).getByRole('textbox', { name: 'Note' })).toHaveTextContent('Imported doseFollow up[1]'));
  fireEvent.click(within(dialog()).getByRole('button', { name: 'Cancel' }));
  fireEvent.click(screen.getByRole('button', { name: /save to github/i }));
  await waitFor(() => expect(saveMarkdownFile).toHaveBeenCalledTimes(1));
  const saved = parseArticleDocument(jest.mocked(saveMarkdownFile).mock.calls[0][1]);
  expect(saved.content).toContain(mark('[Drug](snomed:12345)', imported));
  expect(saved.data.references).toEqual([{ id: 'new-guideline', text: 'Imported source' }]);
});

it('recognizes double tap and rejects a stale selection', () => {
  render(<Editor isAuthor currentUser="user_writer" initialContent={article(`${mark('Drug')} then ${mark('Drug')}.`)} filePath="editorial/test.md" />);
  const editor = editorDom().editor;
  const second = editorDom().querySelectorAll('[data-treatment-details]')[1];
  function pointer(type: string) {
    const event = new MouseEvent(type, { bubbles: true, cancelable: true, clientX: 10, clientY: 10 });
    Object.defineProperties(event, { pointerType: { value: 'touch' }, pointerId: { value: 1 }, isPrimary: { value: true } });
    fireEvent(second, event);
  }
  pointer('pointerdown'); pointer('pointerup');
  expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
  pointer('pointerdown'); pointer('pointerup');
  expect(dialog()).toBeInTheDocument();
  act(() => { editor.commands.setContent('Changed article'); });
  fireEvent.click(within(dialog()).getByRole('button', { name: 'Save marker' }));
  expect(within(dialog()).getByRole('alert')).toHaveTextContent('The article changed');
  expect(editor.getText()).toBe('Changed article');
});

it('does not allow readers to edit or remove a treatment mark', () => {
  render(<Editor isStudentReviewer currentUser="user_student" initialContent={article(mark('Drug'))} filePath="editorial/test.md" />);
  expect(screen.getByRole('button', { name: 'Insert / edit treatment marker' })).toBeDisabled();
  fireEvent.doubleClick(editorDom().querySelector('[data-treatment-details]')!);
  expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
  fireEvent.click(screen.getByRole('button', { name: 'Treatment details: Drug' }));
  expect(within(dialog()).getByLabelText('Marker note preview')).toHaveTextContent('[1]');
  expect(within(dialog()).queryByRole('button', { name: 'Save marker' })).not.toBeInTheDocument();
  expect(within(dialog()).queryByRole('button', { name: 'Remove marker' })).not.toBeInTheDocument();
  fireEvent.click(within(dialog()).getByRole('button', { name: 'Close' }));
  expect(markdown(editorDom().editor)).toBe(mark('Drug'));
});

it('opens the exact treatment marker for editing without changing the article on open', async () => {
  const first = { details: 'First dose', referenceIds: ['a'] };
  const second = { details: 'Second dose', referenceIds: ['b'] };
  const body = `${mark('**Drug** and dose', first)}${mark('Drug', second)}.`;
  render(<Editor isAuthor currentUser="user_writer" initialContent={article(body)} filePath="editorial/test.md" />);
  const editor = editorDom().editor;
  const before = editor.state.doc;
  fireEvent.click(screen.getByRole('button', { name: 'Treatment details: Drug and dose' }));
  await waitFor(() => expect(within(dialog()).getByRole('textbox', { name: 'Note' })).toHaveTextContent('First dose[1]'));
  expect(editor.state.doc).toBe(before);
  fireEvent.click(within(dialog()).getByRole('button', { name: 'Cancel' }));
  fireEvent.click(screen.getByRole('button', { name: 'Treatment details: Drug' }));
  await waitFor(() => expect(within(dialog()).getByRole('textbox', { name: 'Note' })).toHaveTextContent('Second dose[2]'));
  setNoteText(within(dialog()).getByRole('textbox', { name: 'Note' }), 'Revised dose');
  await act(async () => { fireEvent.click(within(dialog()).getByRole('button', { name: 'Save marker' })); });
  expect(treatmentDetailsSnapshot(editor.state.doc).map(({ value }) => value.details)).toEqual(['First dose']);
  expect(markdown(editor)).toContain(articleInfoMarkdown('treatment', 'Revised dose', 'markdown'));
});

const malformedMarks = [
  ['unknown attributes', 'Use <span data-treatment-details="Dose" data-treatment-refs="a" title="unexpected">Drug</span>.', /Invalid treatment details mark/],
  ['missing reference', `Use ${mark('Drug', { ...details, referenceIds: ['missing'] })}.`, /Missing reference: missing/],
  ['empty selection', `Use ${mark(' ')}.`, /nonempty, balanced selection/],
  ['crossing formatting', `Use **${treatmentDetailsMarkdownOpening(details)}Drug** after</span>.`, /nonempty, balanced selection/],
  ['adjacent identical occurrences', `Use ${mark('Drug')}${mark('dose')}.`, /cannot be opened without changing/],
] as const;

it.each(malformedMarks)('rejects %s before raw-to-rich conversion, retaining the entered source', (_name, malformed, error) => {
  render(<Editor isAuthor currentUser="user_writer" initialContent={article('Original article.')} filePath="editorial/test.md" />);
  const editor = editorDom().editor;
  const toggle = screen.getByRole('button', { name: 'Markdown' });
  fireEvent.click(toggle);
  const raw = EditorView.findFromDOM(screen.getByLabelText('Article Markdown'))!;
  act(() => raw.dispatch({ changes: { from: 0, to: raw.state.doc.length, insert: malformed } }));
  fireEvent.click(toggle);
  expect(screen.getByRole('alert')).toHaveTextContent(error);
  expect(toggle).toHaveAttribute('aria-pressed', 'true');
  expect(raw.state.doc.toString()).toBe(malformed);
  expect(editor.getText()).toBe('Original article.');
  act(() => raw.dispatch({ changes: { from: 0, to: raw.state.doc.length, insert: `Use ${mark('Drug')}.` } }));
  fireEvent.click(toggle);
  expect(toggle).toHaveAttribute('aria-pressed', 'false');
  expect(treatmentDetailsSnapshot(editor.state.doc)[0].text).toBe('Drug');
});

it.each(malformedMarks)('rejects %s before importing over the working document', (_name, malformed, error) => {
  render(<Editor isAuthor currentUser="user_writer" initialContent={article('Original article.')} filePath="editorial/test.md" />);
  const editor = editorDom().editor;
  fireEvent.click(screen.getByRole('button', { name: 'Article actions' }));
  fireEvent.click(screen.getByRole('button', { name: 'Import Markdown' }));
  const modal = within(screen.getByRole('dialog', { name: 'Import Markdown' }));
  const input = modal.getByLabelText('Complete article Markdown');
  fireEvent.change(input, { target: { value: article(malformed) } });
  fireEvent.click(modal.getByRole('button', { name: 'Import into editor' }));
  expect(modal.getByRole('alert')).toHaveTextContent(error);
  expect(input).toHaveValue(article(malformed));
  expect(editor.getText()).toBe('Original article.');
});

it('keeps malformed existing annotations accessible for repair and prevents a reviewer from changing their raw source', () => {
  const source = malformedMarks[0][1];
  const view = render(<Editor isStudentReviewer currentUser="user_student" initialContent={article(source)} filePath="editorial/test.md" />);
  expect(screen.getByRole('alert')).toHaveTextContent('Invalid treatment details mark');
  expect(screen.getByRole('button', { name: 'Markdown' })).toHaveAttribute('aria-pressed', 'true');
  const articleActions = screen.getByRole('button', { name: 'Article actions' });
  fireEvent.click(articleActions);
  expect(screen.getByRole('button', { name: 'Import Markdown' })).toBeDisabled();
  fireEvent.keyDown(articleActions, { key: 'Escape' });
  const raw = EditorView.findFromDOM(screen.getByLabelText('Article Markdown'))!;
  expect(raw.state.doc.toString()).toBe(source + '\n');
  expect(raw.contentDOM).toHaveAttribute('contenteditable', 'false');
  fireEvent.click(screen.getByRole('button', { name: 'Markdown' }));
  expect(screen.getByRole('alert')).toHaveTextContent('Invalid treatment details mark');
  view.unmount();
  render(<Editor isAuthor currentUser="user_writer" initialContent={article(source)} filePath="editorial/test.md" />);
  const editable = EditorView.findFromDOM(screen.getByLabelText('Article Markdown'))!;
  act(() => editable.dispatch({ changes: { from: 0, to: editable.state.doc.length, insert: `Use ${mark('Drug')}.` } }));
  fireEvent.click(screen.getByRole('button', { name: 'Markdown' }));
  expect(treatmentDetailsSnapshot(editorDom().editor.state.doc)[0].text).toBe('Drug');
});

it('allows legacy citation repair in the rich editor when no malformed treatment mark exists', () => {
  render(<Editor isAuthor currentUser="user_writer" initialContent={article('Legacy citation [@missing].')} filePath="editorial/test.md" />);
  const toggle = screen.getByRole('button', { name: 'Markdown' });
  expect(toggle).toHaveAttribute('aria-pressed', 'false');
  fireEvent.click(toggle);
  const raw = EditorView.findFromDOM(screen.getByLabelText('Article Markdown'))!;
  act(() => raw.dispatch({ changes: { from: 0, to: raw.state.doc.length, insert: `Legacy citation [@missing]. Use ${mark('Drug')}.` } }));
  fireEvent.click(toggle);
  expect(toggle).toHaveAttribute('aria-pressed', 'false');
  expect(treatmentDetailsSnapshot(editorDom().editor.state.doc)[0].text).toBe('Drug');
  fireEvent.click(screen.getByRole('button', { name: 'References' }));
  expect(screen.getByRole('alert')).toHaveTextContent('Missing reference: missing');
});
