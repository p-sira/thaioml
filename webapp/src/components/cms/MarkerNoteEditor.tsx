'use client';

import { createContext, useContext, useId, useState, type ReactNode } from 'react';
import { EditorContent, NodeViewWrapper, ReactNodeViewRenderer, useEditor, useEditorState, type NodeViewProps } from '@tiptap/react';
import type { JSONContent } from '@tiptap/core';
import { Slice } from '@tiptap/pm/model';
import type { MarkdownStorage } from 'tiptap-markdown';
import { Link as LinkIcon } from 'lucide-react';
import type { PhrasingContent } from 'mdast';
import { citationSyntax, type ArticleReference } from '@/lib/citations';
import { markerNoteContent, type MarkerNoteFormat } from '@/lib/marker-note';
import { snomedLinkId } from '@/lib/terminology';
import InlineFormatButtons from './InlineFormatButtons';
import TermSearchDialog from './TermSearchDialog';
import { Citation } from './extensions/Citation';
import { markerNoteDocument, markerNoteExtensions } from './extensions/MarkerNote';

function displayNode(node: PhrasingContent, key: number, numbers: ReadonlyMap<string, number>): ReactNode {
  switch (node.type) {
    case 'text':
      return node.data?.markerCitationIds
        ? <sup key={key}>[{node.data.markerCitationIds.map(id => numbers.get(id) ?? `@${id}`).join(', ')}]</sup>
        : node.value;
    case 'strong':
      return <strong key={key}>{node.children.map((child, index) => displayNode(child, index, numbers))}</strong>;
    case 'emphasis':
      return <em key={key}>{node.children.map((child, index) => displayNode(child, index, numbers))}</em>;
    case 'inlineCode':
      return <code key={key}>{node.value}</code>;
    case 'link':
      return <a key={key} className="text-accent underline" href={`/studio/concept/${snomedLinkId(node.url)}`}
        target="_blank" rel="noreferrer">{node.children.map((child, index) => displayNode(child, index, numbers))}</a>;
    default:
      return null;
  }
}

export function MarkerNotePreview({ text, format, numbers }: {
  text: string;
  format?: MarkerNoteFormat;
  numbers: ReadonlyMap<string, number>;
}) {
  return <div className="whitespace-pre-wrap break-words" aria-label="Marker note preview">
    {markerNoteContent(text, format).map((node, index) => displayNode(node, index, numbers))}
  </div>;
}

const CitationNumbers = createContext<ReadonlyMap<string, number>>(new Map());

function NoteCitationView({ node }: NodeViewProps) {
  const numbers = useContext(CitationNumbers);
  const ids: string[] = node.attrs.ids;
  return <NodeViewWrapper as="sup" className="text-accent" contentEditable={false} title={citationSyntax(ids)}>
    [{ids.map(id => numbers.get(id) ?? `@${id}`).join(', ')}]
  </NodeViewWrapper>;
}

const NoteCitation = Citation.extend({
  addProseMirrorPlugins() { return []; },
  addNodeView() { return ReactNodeViewRenderer(NoteCitationView, { as: 'span' }); },
});

export default function MarkerNoteEditor({ label, text, format, onChange, references, numbers }: {
  label: string;
  text: string;
  format?: MarkerNoteFormat;
  onChange: (text: string, format?: MarkerNoteFormat) => void;
  references: ArticleReference[];
  numbers: ReadonlyMap<string, number>;
}) {
  const id = useId();
  const [initialContent] = useState(() => markerNoteDocument(text, format));
  const [searchTerm, setSearchTerm] = useState(false);
  const editor = useEditor({
    extensions: [...markerNoteExtensions, NoteCitation],
    content: initialContent,
    immediatelyRender: false,
    autofocus: 'end',
    enablePasteRules: false,
    editorProps: {
      clipboardTextParser: (text, _context, _plain, view) =>
        new Slice(view.state.schema.nodeFromJSON(markerNoteDocument(text)).content, 1, 1),
      attributes: {
        role: 'textbox', 'aria-labelledby': id, 'aria-multiline': 'true', 'data-dialog-focus': '',
        class: 'min-h-28 whitespace-pre-wrap break-words rounded-md border border-border bg-surface px-3 py-2 focus:outline-none focus:ring-1 focus:ring-accent',
      },
    },
    onUpdate: ({ editor }) => {
      let formatted = format === 'markdown';
      editor.state.doc.descendants(node => {
        if (node.marks.length || node.type.name === 'citation') formatted = true;
      });
      const markdown = (editor.storage as unknown as { markdown: MarkdownStorage }).markdown;
      if (formatted) onChange(markdown.getMarkdown(), 'markdown');
      else onChange(editor.getText({ blockSeparator: '\n' }));
    },
  });
  const active = useEditorState({
    editor,
    selector: ({ editor }) => ({ bold: editor?.isActive('bold'), italic: editor?.isActive('italic') }),
  });

  function insertCitation(id: string) {
    if (!editor || !references.some(reference => reference.id === id)) return;
    const { to, empty } = editor.state.selection;
    const content: JSONContent[] = [{ type: 'citation', attrs: { ids: [id] } }];
    if (!empty) content.unshift({ type: 'text', text: ' ' });
    editor.chain().insertContentAt(to, content).focus().run();
  }

  function insertLink(id: string, term: string) {
    if (!editor || !/^\d+$/.test(id)) return;
    const href = `snomed:${id}`;
    const { from, to, $from, $to, empty } = editor.state.selection;
    const selectedText = editor.state.doc.textBetween(from, to);
    if (!empty && $from.sameParent($to) && selectedText.length === to - from) {
      editor.commands.setLink({ href });
    } else {
      editor.commands.insertContentAt(to, { type: 'text', text: term, marks: [{ type: 'link', attrs: { href } }] });
    }
    setSearchTerm(false);
    editor.commands.focus();
  }

  return (
    <div>
      <span className="block font-medium" id={id}>{label}</span>
      <div className="mt-1 flex flex-wrap items-center gap-1" role="group" aria-label="Marker formatting">
        <InlineFormatButtons onBold={() => editor?.chain().focus().toggleBold().run()}
          onItalic={() => editor?.chain().focus().toggleItalic().run()} bold={active?.bold ?? false} italic={active?.italic ?? false} />
        <button type="button" title="Insert SNOMED link" aria-label="Insert SNOMED link" aria-haspopup="dialog"
          className="rounded p-1.5 text-foreground-muted hover:bg-border/60 hover:text-foreground"
          onMouseDown={event => event.preventDefault()} onClick={() => setSearchTerm(true)}>
          <LinkIcon className="h-4 w-4" />
        </button>
        <select aria-label="Insert citation" value="" disabled={!references.length}
          className="max-w-full rounded border border-border bg-surface p-1 text-sm"
          onChange={event => insertCitation(event.target.value)}>
          <option value="" disabled>Insert citation</option>
          {references.map(reference => <option key={reference.id} value={reference.id}>{reference.id} · {reference.text}</option>)}
        </select>
      </div>
      <CitationNumbers.Provider value={numbers}>
        <EditorContent className="mt-1" editor={editor} />
      </CitationNumbers.Provider>
      {searchTerm && <TermSearchDialog onClose={() => setSearchTerm(false)} onInsert={insertLink} />}
    </div>
  );
}
