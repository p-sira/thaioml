import { createDocument, getHTMLFromFragment, type Editor } from '@tiptap/core';
import { Fragment, type Node as ProseMirrorNode } from '@tiptap/pm/model';
import { Table, TableCell, TableHeader, TableRow } from '@tiptap/extension-table';
import type { MarkdownNodeSpec, MarkdownStorage } from 'tiptap-markdown';

type Alignment = 'left' | 'center' | 'right' | null;
const alignment = (cell: ProseMirrorNode): Alignment =>
  ['left', 'center', 'right'].includes(cell.attrs.align) ? cell.attrs.align : null;
const separators: Record<NonNullable<Alignment>, string> = { left: ':---', center: ':---:', right: '---:' };

function tableIssue(table: ProseMirrorNode): string | null {
  const header = table.firstChild;
  if (!header?.childCount) return 'A table needs a header row.';
  for (let row = 0; row < table.childCount; row++) {
    const cells = table.child(row);
    if (cells.childCount !== header.childCount) return 'Every table row must have the same number of columns.';
    for (let col = 0; col < cells.childCount; col++) {
      const cell = cells.child(col);
      if (cell.attrs.colspan !== 1 || cell.attrs.rowspan !== 1) return 'Merged cells are not supported in Markdown tables.';
      if (cell.type.name !== (row === 0 ? 'tableHeader' : 'tableCell')) return 'Only the first row may contain header cells.';
      if (cell.childCount !== 1 || cell.firstChild?.type.name !== 'paragraph') return 'Use inline text and formatting within each table cell; lists and multiple paragraphs are not supported.';
      if (row && alignment(cell) && alignment(cell) !== alignment(header.child(col))) return 'Markdown tables require one alignment per column.';
    }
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

// Use the normal inline serializer for links, marks and citation atoms.
// The default table serializer drops alignment and literal pipe delimiters.
const markdown: MarkdownNodeSpec = {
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
      table.forEach((row, _, index) => {
        state.write('| ');
        row.forEach((cell, _, col) => {
          if (col) state.write(' | ');
          const start = buffer.out.length;
          state.renderInline(cell.firstChild!, false);
          buffer.out = buffer.out.slice(0, start) + buffer.out.slice(start).replace(/\|/g, '\\|');
        });
        state.write(' |');
        state.ensureNewLine();
        if (index === 0) {
          const columns: string[] = [];
          row.forEach(cell => {
            const align = alignment(cell);
            columns.push(align ? separators[align] : '---');
          });
          state.write('| ' + columns.join(' | ') + ' |');
          state.ensureNewLine();
        }
      });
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

// Newly inserted cells may have null alignment; the header is authoritative.
export function tableSnapshot(doc: ProseMirrorNode) {
  return tables(doc).map(table => {
    const rows: unknown[][] = [];
    const header = table.firstChild!;
    table.forEach(row => {
      const cells: unknown[] = [];
      row.forEach((cell, _, col) => cells.push({
        type: cell.type.name,
        alignment: alignment(header.child(col)),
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
