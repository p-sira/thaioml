'use client';

import { useEditorState, type Editor } from '@tiptap/react';
import { Table2 } from 'lucide-react';
import { canMergeMarkdownCells, mergeMarkdownCells } from './extensions/MarkdownTable';

export default function TableToolbar({ editor }: { editor: Editor }) {
  const controls = useEditorState({
    editor,
    selector: ({ editor: current }) => ({
      inTable: current.isActive('table'),
      inHeader: current.isActive('tableHeader'),
      canInsert: current.can().insertTable({ rows: 3, cols: 3, withHeaderRow: true }),
      canDeleteRow: current.can().deleteRow(),
      canDeleteColumn: current.can().deleteColumn(),
      canMerge: canMergeMarkdownCells(current),
      canSplit: current.can().splitCell(),
    }),
  });
  const style = 'px-2 py-1 rounded text-xs text-foreground-muted hover:text-foreground hover:bg-border/60 disabled:opacity-40 transition';
  return (
    <div className="flex flex-wrap items-center gap-1">
      <button type="button" title="Insert table" aria-label="Insert table" className={style}
        disabled={controls.inTable || !controls.canInsert}
        onClick={() => editor.chain().focus().insertTable({ rows: 3, cols: 3, withHeaderRow: true }).run()}>
        <Table2 className="w-4 h-4" />
      </button>
      {!controls.inTable && <button type="button" className={style} disabled={!controls.canInsert}
        onClick={() => editor.chain().focus().insertTable({ rows: 3, cols: 3, withHeaderRow: false }).run()}>
        Insert headerless table
      </button>}
      {controls.inTable && <>
        <button type="button" className={style} onClick={() => editor.chain().focus().addRowAfter().run()}>Add row below</button>
        <button type="button" className={style} onClick={() => editor.chain().focus().addColumnAfter().run()}>Add column right</button>
        <button type="button" className={style} disabled={!controls.canMerge} title="Select adjacent cells to merge" onClick={() => mergeMarkdownCells(editor)}>Merge cells</button>
        <button type="button" className={style} disabled={!controls.canSplit} onClick={() => editor.chain().focus().splitCell().run()}>Split cell</button>
        <button type="button" className={style} disabled={controls.inHeader || !controls.canDeleteRow}
          onClick={() => editor.chain().focus().deleteRow().run()}>Delete row</button>
        <button type="button" className={style} disabled={!controls.canDeleteColumn}
          onClick={() => editor.chain().focus().deleteColumn().run()}>Delete column</button>
        <button type="button" className={style} onClick={() => editor.chain().focus().deleteTable().run()}>Delete table</button>
      </>}
    </div>
  );
}
