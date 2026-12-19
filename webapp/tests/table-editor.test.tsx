import '@testing-library/jest-dom';
import { Editor as TiptapEditor } from '@tiptap/core';
import StarterKit from '@tiptap/starter-kit';
import { Markdown, type MarkdownStorage } from 'tiptap-markdown';
import { render, screen, fireEvent, waitFor, act } from '@testing-library/react';
import { EditorView } from '@codemirror/view';
import matter from 'gray-matter';
import { stringifyArticleDocument } from '@/lib/article-document';
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import MarkdownIt from 'markdown-it';
import multiMarkdownTable from 'markdown-it-multimd-table';
import Editor, { articleEditorExtensions } from '@/components/cms/Editor';
import { Citation } from '@/components/cms/extensions/Citation';
import { CommentMark } from '@/components/cms/extensions/CommentMark';
import { HighlightMark } from '@/components/cms/extensions/HighlightMark';
import { TextColorMark } from '@/components/cms/extensions/TextColorMark';
import { canMergeMarkdownCells, mergeMarkdownCells, markdownTableExtensions, markdownTableIssue, tableSnapshot, validateMarkdownTableRoundTrip } from '@/components/cms/extensions/MarkdownTable';
import { saveMarkdownFile } from '@/app/actions/github';
import { installCitationRule } from '@/lib/citations';

jest.mock('next/navigation', () => ({ useRouter: () => ({ push: jest.fn() }) }));
jest.mock('@/app/actions/github', () => ({ saveMarkdownFile: jest.fn(async (_path: string, content: string) => ({ success: true, content, sha: 'saved-sha' })), moveMarkdownFile: jest.fn() }));
jest.mock('@/app/actions/medical', () => ({ autoLinkContent: jest.fn(), getSnomedSuggestion: jest.fn() }));

const source = [
  'Before.',
  '',
  '| Test | Result | Evidence |',
  '| :--- | ---: | :---: |',
  '| **Bold** and *italic* | [Term](snomed:123) | [@a; @b] |',
  '| a \\| b | `x\\|y` | |',
  '| <mark data-highlight="emerald">Note</mark> | first<br>second | [Site](https://example.org) |',
  '',
  'After.',
].join('\n');

function makeEditor(content: string) {
  return new TiptapEditor({
    extensions: [
      StarterKit.configure({ link: { protocols: ['snomed'], openOnClick: false } }),
      Markdown, ...markdownTableExtensions, Citation, CommentMark, HighlightMark, TextColorMark,
    ],
    content,
  });
}

function markdown(editor: TiptapEditor) {
  return (editor.storage as unknown as { markdown: MarkdownStorage }).markdown.getMarkdown();
}

function firstCell(editor: TiptapEditor, header = false) {
  let result = -1;
  editor.state.doc.descendants((node, pos) => {
    if (result < 0 && node.type.name === (header ? 'tableHeader' : 'tableCell')) result = pos + 2;
  });
  if (result < 0) throw new Error('No table cell');
  return result;
}

describe('Studio Markdown tables', () => {
  beforeAll(() => {
    Object.defineProperty(Range.prototype, 'getClientRects', { configurable: true, value: () => [] });
    Object.defineProperty(Range.prototype, 'getBoundingClientRect', { configurable: true, value: () => new DOMRect() });
  });
  beforeEach(() => {
    jest.clearAllMocks();
    localStorage.clear();
  });

  it('round-trips alignment, rich text, links, literal pipes, code, empty cells, line breaks and citation-only cells', () => {
    const editor = makeEditor(source);
    try {
      expect(editor.view.dom.querySelectorAll('table')).toHaveLength(1);
      expect(editor.view.dom.querySelectorAll('td')).toHaveLength(9);
      expect(editor.view.dom.querySelector('td a')).toHaveAttribute('href', 'snomed:123');
      const before = tableSnapshot(editor.state.doc);
      const saved = markdown(editor);
      expect(saved).toContain('| :--- | ---: | :---: |');
      expect(saved).toContain('a \\| b');
      expect(saved).toContain('[@a; @b]');
      validateMarkdownTableRoundTrip(editor, saved);
      editor.commands.setContent(saved);
      expect(tableSnapshot(editor.state.doc)).toEqual(before);
    } finally {
      editor.destroy();
    }
  });

  it.each([
    'a \\| b',
    'Plain text; `code`',
  ])('round-trips whole-cell bold formatting: %s', content => {
    const editor = makeEditor('| A | B |\n| --- | --- |\n| ' + content + ' | Next **bold** word |\n| More | Text |');
    try {
      const from = firstCell(editor);
      const to = editor.state.doc.resolve(from).end();
      editor.commands.setTextSelection({ from, to });
      editor.commands.setBold();
      validateMarkdownTableRoundTrip(editor, markdown(editor));
    } finally {
      editor.destroy();
    }
  });

  it('saves whole-cell bold formatting around a SNOMED link without requiring draft recovery', async () => {
    const body = '| Organism | Features |\n| --- | --- |\n| [Group D](snomed:55547008) non-enterococcus; formerly S. bovis group | Next **bold** word |';
    const initial = stringifyArticleDocument(body, { title: 'Tables', review_status: 'drafting', active_author: 'user_writer' });
    const { container } = render(<Editor initialContent={initial} filePath="editorial/table.md" isAuthor currentUser="user_writer" />);
    await waitFor(() => expect(container.querySelector('.ProseMirror table')).toBeInTheDocument());
    const editor = (container.querySelector('.ProseMirror') as HTMLElement & { editor: TiptapEditor }).editor;
    const from = firstCell(editor);
    const to = editor.state.doc.resolve(from).end();
    act(() => { editor.commands.setTextSelection({ from, to }); editor.commands.setBold(); });
    const serialized = markdown(editor);
    // Genuine loss of emphasis, a link, or text must still be rejected.
    expect(() => validateMarkdownTableRoundTrip(editor, serialized.replace('**non-enterococcus; formerly S. bovis group**', 'non-enterococcus; formerly S. bovis group'))).toThrow(/without changing/);
    expect(() => validateMarkdownTableRoundTrip(editor, serialized.replace('55547008', '123'))).toThrow(/without changing/);
    expect(() => validateMarkdownTableRoundTrip(editor, serialized.replace('formerly ', ''))).toThrow(/without changing/);
    fireEvent.click(screen.getByRole('button', { name: /save to github/i }));
    await waitFor(() => expect(saveMarkdownFile).toHaveBeenCalled());
    const saved = matter(jest.mocked(saveMarkdownFile).mock.calls[0][1]).content;
    expect(saved).toContain('[**Group D**](snomed:55547008) **non-enterococcus; formerly S. bovis group**');
    expect(saved).toContain('Next **bold** word');
  });

  const boldAudit = process.env.THAIOML_BOLD_AUDIT_FILE;
  (boldAudit ? it : it.skip)('audits whole-cell bold formatting in the reported article', () => {
    const body = matter(readFileSync(boldAudit!, 'utf8')).content.split('```thaioml-references')[0];
    const editor = new TiptapEditor({ extensions: articleEditorExtensions(), content: body });
    try {
      const cells: { from: number; to: number; text: string }[] = [];
      editor.state.doc.descendants((node, pos) => {
        if (node.type.name === 'tableCell' || node.type.name === 'tableHeader') {
          cells.push({ from: pos + 2, to: pos + node.nodeSize - 2, text: node.textContent });
        }
      });
      const failures: string[] = [];
      for (const { from, to, text } of cells) {
        editor.commands.setContent(body);
        editor.commands.setTextSelection({ from, to });
        editor.commands.setBold();
        try { validateMarkdownTableRoundTrip(editor, markdown(editor)); }
        catch { failures.push(text); }
      }
      console.log({ cells: cells.length, failures });
      expect(failures).toEqual([]);
    } finally {
      editor.destroy();
    }
  }, 120_000);

  it('supports structural operations without dropping cell content', () => {
    const editor = makeEditor(source);
    try {
      editor.commands.setTextSelection(firstCell(editor));
      expect(editor.commands.addRowAfter()).toBe(true);
      expect(editor.commands.addColumnAfter()).toBe(true);
      expect(editor.view.dom.querySelectorAll('tr')).toHaveLength(5);
      expect(editor.view.dom.querySelectorAll('th')).toHaveLength(4);
      validateMarkdownTableRoundTrip(editor, markdown(editor));
      expect(editor.commands.deleteColumn()).toBe(true);
      expect(editor.commands.deleteRow()).toBe(true);
      validateMarkdownTableRoundTrip(editor, markdown(editor));
      expect(editor.commands.deleteTable()).toBe(true);
      expect(editor.view.dom.querySelector('table')).toBeNull();
      expect(markdown(editor)).toContain('After.');
    } finally {
      editor.destroy();
    }
  });

  it('merges a rectangle of populated cells, preserves their inline content and splits it after reloading', () => {
    const editor = makeEditor('| A | B | C |\n| --- | --- | --- |\n| **First** | [Term](snomed:123) | Z |\n| [@a] | `x\\|y` | W |');
    try {
      const positions: number[] = [];
      editor.state.doc.descendants((node, pos) => {
        if (node.type.name === 'tableCell') positions.push(pos);
      });
      editor.commands.setCellSelection({ anchorCell: positions[0], headCell: positions[4] });
      expect(editor.isActive('table')).toBe(true);
      expect(canMergeMarkdownCells(editor)).toBe(true);
      expect(mergeMarkdownCells(editor)).toBe(true);
      const merged = editor.view.dom.querySelector('td[colspan="2"][rowspan="2"]');
      expect(merged).toHaveTextContent('FirstTerm[@a]x|y');
      expect(merged?.querySelectorAll('br')).toHaveLength(3);
      const saved = markdown(editor);
      expect(saved).toContain('| ^^ || W |');
      expect(saved).toContain('[Term](snomed:123)');
      expect(saved).toContain('[@a]');
      validateMarkdownTableRoundTrip(editor, saved);
      editor.commands.setContent(saved);
      expect(editor.view.dom.querySelector('td[colspan="2"][rowspan="2"]')).not.toBeNull();
      editor.commands.setTextSelection(firstCell(editor));
      expect(editor.commands.splitCell()).toBe(true);
      expect(editor.view.dom.querySelectorAll('td')).toHaveLength(6);
      validateMarkdownTableRoundTrip(editor, markdown(editor));
    } finally {
      editor.destroy();
    }
  });

  it('allows horizontal header spans, but forbids merging across the header/body boundary', () => {
    const editor = makeEditor('| A | B |\n| :--- | ---: |\n| X | Y |');
    try {
      const positions: number[] = [];
      editor.state.doc.descendants((node, pos) => {
        if (node.type.name === 'tableHeader' || node.type.name === 'tableCell') positions.push(pos);
      });
      editor.commands.setCellSelection({ anchorCell: positions[0], headCell: positions[2] });
      expect(canMergeMarkdownCells(editor)).toBe(false);
      editor.commands.setCellSelection({ anchorCell: positions[0], headCell: positions[1] });
      expect(mergeMarkdownCells(editor)).toBe(true);
      expect(markdown(editor)).toContain('| A<br>B ||');
      expect(markdown(editor)).toContain('| :--- | ---: |');
      validateMarkdownTableRoundTrip(editor, markdown(editor));
    } finally {
      editor.destroy();
    }
  });

  it('round-trips headerless tables and allows a vertical merge from the first row', () => {
    const editor = makeEditor('| :--- | ---: |\n| **RUQ**<br>Liver | LUQ |\n| RLQ | LLQ |');
    try {
      expect(editor.view.dom.querySelectorAll('th')).toHaveLength(0);
      expect(editor.view.dom.querySelectorAll('td')).toHaveLength(4);
      const saved = markdown(editor);
      expect(saved.trimStart()).toMatch(/^\| :--- \| ---: \|/);
      validateMarkdownTableRoundTrip(editor, saved);
      const positions: number[] = [];
      editor.state.doc.descendants((node, pos) => {
        if (node.type.name === 'tableCell') positions.push(pos);
      });
      editor.commands.setCellSelection({ anchorCell: positions[0], headCell: positions[2] });
      expect(canMergeMarkdownCells(editor)).toBe(true);
      expect(mergeMarkdownCells(editor)).toBe(true);
      const merged = markdown(editor);
      expect(merged).toContain('| ^^ | LLQ |');
      validateMarkdownTableRoundTrip(editor, merged);
      editor.commands.setContent(merged);
      expect(editor.view.dom.querySelector('td[rowspan="2"]')).toHaveTextContent('RUQLiverRLQ');
    } finally {
      editor.destroy();
    }
  });

  it('rejects tables that cannot be represented losslessly in GFM', () => {
    const editor = makeEditor(source);
    try {
      editor.commands.setTextSelection(firstCell(editor));
      editor.commands.splitBlock();
      expect(markdownTableIssue(editor.state.doc)).toMatch(/multiple paragraphs/);
      expect(() => validateMarkdownTableRoundTrip(editor, markdown(editor))).toThrow(/multiple paragraphs/);
      editor.commands.setContent(source);
      expect(() => validateMarkdownTableRoundTrip(editor, markdown(editor).replace('Bold', 'Changed'))).toThrow(/without changing/);
    } finally {
      editor.destroy();
    }
  });

  it('renders a table in the full Studio and preserves table source on metadata-only saves', async () => {
    const initial = stringifyArticleDocument(source, {
      title: 'Tables', review_status: 'drafting', active_author: 'user_writer', references: [{ id: 'a', text: 'First' }, { id: 'b', text: 'Second' }],
    });
    render(<Editor initialContent={initial} filePath="editorial/table.md" isAuthor currentUser="user_writer" />);
    await waitFor(() => expect(document.querySelector('.ProseMirror table')).toBeInTheDocument());
    expect(screen.getByRole('button', { name: 'Insert table' })).toBeEnabled();
    fireEvent.click(screen.getByRole('button', { name: /save to github/i }));
    await waitFor(() => expect(saveMarkdownFile).toHaveBeenCalled());
    expect(matter(jest.mocked(saveMarkdownFile).mock.calls[0][1]).content).toBe(matter(initial).content);
  });

  it('inserts a table through Studio and saves multiline header and body cells', async () => {
    const initial = matter.stringify('Existing prose.\n', { title: 'Tables', review_status: 'drafting', active_author: 'user_writer' });
    render(<Editor initialContent={initial} filePath="editorial/table.md" isAuthor currentUser="user_writer" />);
    fireEvent.click(await screen.findByRole('button', { name: 'Insert table' }));
    await waitFor(() => expect(document.querySelectorAll('.ProseMirror th')).toHaveLength(3));
    fireEvent.click(await screen.findByRole('button', { name: 'Add row below' }));
    await waitFor(() => expect(document.querySelectorAll('.ProseMirror tr')).toHaveLength(4));
    const dom = document.querySelector('.ProseMirror')!;
    const editor = (dom as HTMLElement & { editor: TiptapEditor }).editor;
    act(() => {
      editor.commands.setTextSelection(firstCell(editor, true));
      editor.commands.insertContent('Header');
      fireEvent.keyDown(dom, { key: 'Enter' });
      editor.commands.insertContent('continued');
      editor.commands.setTextSelection(firstCell(editor));
      editor.commands.insertContent('First');
      fireEvent.keyDown(dom, { key: 'Enter' });
      fireEvent.keyDown(dom, { key: 'Enter', shiftKey: true });
      editor.commands.insertContent('Last');
      fireEvent.keyDown(dom, { key: 'Enter' });
      const from = firstCell(editor);
      editor.commands.setTextSelection({ from, to: editor.state.doc.resolve(from).end() });
      editor.commands.setBold();
    });
    const editedTable = tableSnapshot(editor.state.doc);
    fireEvent.click(screen.getByRole('button', { name: /save to github/i }));
    await waitFor(() => expect(saveMarkdownFile).toHaveBeenCalled());
    const saved = matter(jest.mocked(saveMarkdownFile).mock.calls[0][1]).content;
    expect(saved).toContain('| Header<br>continued |');
    expect(saved).toContain('| **First<br><br>Last<br>** |');
    expect(saved).toContain('| --- | --- | --- |');
    expect(saved).not.toContain('<table');
    expect(saved).toContain('Existing prose.');
    act(() => { editor.commands.setContent(saved); });
    expect(tableSnapshot(editor.state.doc)).toEqual(editedTable);
  });

  it('locks table insertion for a reviewer', async () => {
    render(<Editor initialContent={matter.stringify(source, { title: 'Tables', review_status: 'in_review' })}
      filePath="editorial/table.md" isReviewer />);
    expect(await screen.findByRole('button', { name: 'Insert table' })).toBeDisabled();
  });

  it('creates and saves a headerless grid through Studio Markdown mode', async () => {
    const initial = matter.stringify('Existing prose.\n', { title: 'Tables', review_status: 'drafting', active_author: 'user_writer' });
    render(<Editor initialContent={initial} filePath="editorial/table.md" isAuthor currentUser="user_writer" />);
    await screen.findByRole('button', { name: 'Insert table' });
    expect(screen.queryByRole('button', { name: 'Insert headerless table' })).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Markdown' }));
    const view = EditorView.findFromDOM(screen.getByLabelText('Article Markdown'))!;
    const grid = '| --- | --- |\n| A | B |\n| C | D |\n';
    act(() => view.dispatch({ changes: { from: view.state.doc.length, insert: '\n' + grid } }));
    fireEvent.click(screen.getByRole('button', { name: 'Markdown' }));
    await waitFor(() => expect(document.querySelectorAll('.ProseMirror td')).toHaveLength(4));
    expect(document.querySelectorAll('.ProseMirror th')).toHaveLength(0);
    fireEvent.click(screen.getByRole('button', { name: /save to github/i }));
    await waitFor(() => expect(saveMarkdownFile).toHaveBeenCalled());
    expect(matter(jest.mocked(saveMarkdownFile).mock.calls[0][1]).content).toContain(grid);
  });

  // Opt-in audit for a local editorial corpus, which is intentionally not
  // checked into main. Compare the original rendered tables as well as the
  // editor's structured cells after serialization.
  const corpus = process.env.THAIOML_TABLE_AUDIT_DIR;
  (corpus ? it : it.skip)('round-trips every table in the local article corpus', () => {
    const parser = new MarkdownIt({ html: true }).use(multiMarkdownTable, { rowspan: true, headerless: true, multibody: false, autolabel: false });
    installCitationRule(parser);
    parser.renderer.rules.thaioml_citation = (tokens, i) => `<span data-citation-ids="${tokens[i].meta.join(';')}"></span>`;
    const renderedTables = (body: string) => {
      const doc = new DOMParser().parseFromString(parser.render(body), 'text/html');
      return Array.from(doc.querySelectorAll('table'), table => table.outerHTML);
    };
    let files = 0;
    let count = 0;
    const failures: string[] = [];
    for (const file of readdirSync(corpus!).filter(name => name.endsWith('.md'))) {
      const body = matter(readFileSync(join(corpus!, file), 'utf8')).content;
      if (!parser.parse(body, {}).some(token => token.type === 'table_open')) continue;
      const original = renderedTables(body);
      files++;
      count += original.length;
      const editor = makeEditor(body);
      try {
        const saved = markdown(editor);
        validateMarkdownTableRoundTrip(editor, saved);
        expect(renderedTables(saved)).toEqual(original);
      } catch (error) {
        failures.push(`${file}: ${error instanceof Error ? error.message : String(error)}`);
      } finally {
        editor.destroy();
      }
    }
    console.log(`Table audit: ${count} tables in ${files} articles`);
    expect(files).toBeGreaterThan(0);
    expect(failures).toEqual([]);
  }, 60_000);
});
