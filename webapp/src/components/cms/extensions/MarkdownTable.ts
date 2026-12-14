import { createDocument, getHTMLFromFragment, type Editor } from '@tiptap/core';
import { Fragment, type Node as ProseMirrorNode } from '@tiptap/pm/model';
import { CellSelection, TableMap, selectedRect } from '@tiptap/pm/tables';
import { Table, TableCell, TableHeader, TableRow } from '@tiptap/extension-table';
import type { MarkdownNodeSpec, MarkdownStorage } from 'tiptap-markdown';
import multiMarkdownTable from 'markdown-it-multimd-table';
import type MarkdownIt from 'markdown-it';

type Alignment = 'left' | 'center' | 'right' | null;
const alignment = (cell: ProseMirrorNode): Alignment =>
  ['left', 'center', 'right'].includes(cell.attrs.align) ? cell.attrs.align : null;
const separators: Record<NonNullable<Alignment>, string> = { left: ':---', center: ':---:', right: '---:' };

const hasHeader = (table: ProseMirrorNode) => table.firstChild?.firstChild?.type.name === 'tableHeader';

function columnAlignments(table: ProseMirrorNode, map: TableMap): Alignment[] {
  return Array.from({ length: map.width }, (_, col) => {
    const headerPos = map.map[col];
    const header = table.nodeAt(headerPos)!;
    if (map.findCell(headerPos).left === col) return alignment(header);
    // A merged header has only one alignment attribute. Retain the alignment
    // of its covered columns from the visible body cells where possible.
    for (let row = 1; row < map.height; row++) {
      const pos = map.map[row * map.width + col];
      if (map.findCell(pos).left === col) {
        const value = alignment(table.nodeAt(pos)!);
        if (value) return value;
      }
    }
    return alignment(header);
  });
}

function tableIssue(table: ProseMirrorNode): string | null {
  const header = table.firstChild;
  if (!header?.childCount) return 'A table needs at least one row.';
  const headed = hasHeader(table);
  const map = TableMap.get(table);
  if (map.problems?.length) return 'Every table row must cover the same number of columns without overlaps.';
  const alignments = columnAlignments(table, map);
  for (const pos of new Set(map.map)) {
    const cell = table.nodeAt(pos)!;
    const { top: row, left: col } = map.findCell(pos);
    if (cell.type.name !== (headed && row === 0 ? 'tableHeader' : 'tableCell')) return 'Only a complete first row may contain header cells.';
    if (headed && !row && cell.attrs.rowspan !== 1) return 'Header cells cannot be merged vertically with body cells.';
    if (cell.childCount !== 1 || cell.firstChild?.type.name !== 'paragraph') return 'Use inline text and formatting within each table cell; lists and multiple paragraphs are not supported.';
    if (row && alignment(cell) && alignment(cell) !== alignments[col]) return 'Markdown tables require one alignment per column.';
  }
  return null;
}

function tables(doc: ProseMirrorNode): ProseMirrorNode[] {
  const result: ProseMirrorNode[] = [];
  doc.descendants(node => {
    if (node.type.name === 'table') {
      result.push(node);
      return false;
    }
  });
  return result;
}

export function markdownTableIssue(doc: ProseMirrorNode): string | null {
  for (const table of tables(doc)) {
    const issue = tableIssue(table);
    if (issue) return issue;
  }
  return null;
}

const configuredParsers = new WeakSet<MarkdownIt>();

// Use the normal inline serializer for links, marks and citation atoms.
// The default table serializer drops alignment and literal pipe delimiters.
const markdown: MarkdownNodeSpec = {
  parse: {
    setup(md) {
      if (configuredParsers.has(md)) return;
      configuredParsers.add(md);
      md.use(multiMarkdownTable, { rowspan: true, headerless: true, multibody: false, autolabel: false });
      // MultiMarkdown recognizes pipes inside code spans without unescaping
      // them. GFM and the publication parser expect escaped table pipes.
      md.core.ruler.after('inline', 'thaioml_table_code_pipes', state => {
        let inTable = 0;
        for (const token of state.tokens) {
          if (token.type === 'table_open') inTable++;
          else if (token.type === 'table_close') inTable--;
          else if (inTable && token.type === 'inline') {
            for (const child of token.children ?? []) {
              if (child.type === 'code_inline') child.content = child.content.replace(/\\\|/g, '|');
            }
          }
        }
      });
    },
  },
  serialize(state, table) {
    if (tableIssue(table)) {
      // Keep complex pasted tables visible, but block changed-body saves until
      // they can be represented in the supported Markdown format.
      state.write(getHTMLFromFragment(Fragment.from(table), this.editor.schema));
      state.closeBlock(table);
      return;
    }
    const buffer = state as typeof state & { out: string; inTable: boolean };
    const previous = buffer.inTable;
    buffer.inTable = true;
    try {
      const map = TableMap.get(table);
      const alignments = columnAlignments(table, map);
      const headed = hasHeader(table);
      const writeDelimiter = () => {
        const columns = alignments.map(align => align ? separators[align] : '---');
        state.write('| ' + columns.join(' | ') + ' |');
        state.ensureNewLine();
      };
      if (!headed) writeDelimiter();
      for (let row = 0; row < map.height; row++) {
        state.write('|');
        for (let col = 0; col < map.width;) {
          const pos = map.map[row * map.width + col];
          const cell = table.nodeAt(pos)!;
          const rect = map.findCell(pos);
          state.write(' ');
          if (rect.top < row) state.write('^^');
          else {
            const start = buffer.out.length;
            state.renderInline(cell.firstChild!, false);
            const content = buffer.out.slice(start).replace(/\|/g, '\\|');
            buffer.out = buffer.out.slice(0, start) + (content === '^^' ? '\\^\\^' : content);
          }
          state.write(' ' + '|'.repeat(rect.right - rect.left));
          col = rect.right;
        }
        state.ensureNewLine();
        if (headed && row === 0) writeDelimiter();
      }
    } finally {
      buffer.inTable = previous;
    }
    state.closeBlock(table);
  },
};

export const MarkdownTable = Table.extend({
  addStorage() { return { ...this.parent?.(), markdown }; },
}).configure({ renderWrapper: true, resizable: false });

export const markdownTableExtensions = [MarkdownTable, TableRow, TableHeader, TableCell];

export function canMergeMarkdownCells(editor: Editor) {
  if (!editor.can().mergeCells()) return false;
  const { table, top, bottom } = selectedRect(editor.state);
  return !hasHeader(table) || top > 0 || bottom === 1;
}

export function mergeMarkdownCells(editor: Editor) {
  if (!canMergeMarkdownCells(editor)) return false;
  return editor.chain().focus().mergeCells().command(({ tr }) => {
    // Native merge retains each source paragraph. Represent those paragraphs
    // as line breaks in the single paragraph supported by our table format.
    if (!(tr.selection instanceof CellSelection)) return true;
    const { $anchorCell } = tr.selection;
    const cell = $anchorCell.nodeAfter;
    if (!cell || cell.childCount < 2) return true;
    const schema = editor.schema;
    let content = Fragment.empty;
    for (let i = 0; i < cell.childCount; i++) {
      const block = cell.child(i);
      if (block.type !== schema.nodes.paragraph) return true;
      if (i) content = content.append(Fragment.from(schema.nodes.hardBreak.create()));
      content = content.append(block.content);
    }
    tr.replaceWith($anchorCell.pos + 1, $anchorCell.pos + cell.nodeSize - 1, schema.nodes.paragraph.create(null, content));
    return true;
  }).run();
}

// Newly inserted cells may have null alignment; the first row is authoritative.
export function tableSnapshot(doc: ProseMirrorNode) {
  return tables(doc).map(table => {
    const rows: unknown[][] = [];
    const map = TableMap.get(table);
    const alignments = columnAlignments(table, map);
    table.forEach((row, rowOffset) => {
      const cells: unknown[] = [];
      row.forEach((cell, cellOffset) => cells.push({
        type: cell.type.name,
        alignment: alignments[map.findCell(rowOffset + cellOffset + 1).left],
        colspan: cell.attrs.colspan,
        rowspan: cell.attrs.rowspan,
        content: cell.content.toJSON(),
      }));
      rows.push(cells);
    });
    return rows;
  });
}

export function validateMarkdownTableRoundTrip(editor: Editor, body: string) {
  const issue = markdownTableIssue(editor.state.doc);
  if (issue) throw new Error(issue);
  const current = tableSnapshot(editor.state.doc);
  if (!current.length) return;
  const storage = editor.storage as unknown as { markdown: MarkdownStorage & { parser: { parse(content: string): string } } };
  const parsed = createDocument(storage.markdown.parser.parse(body), editor.schema);
  if (markdownTableIssue(parsed) || JSON.stringify(current) !== JSON.stringify(tableSnapshot(parsed))) {
    throw new Error('The table cannot be saved without changing its structure or cell content. Simplify the table and try again.');
  }
}
