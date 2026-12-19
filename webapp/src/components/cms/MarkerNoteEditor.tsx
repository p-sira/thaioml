'use client';

import { createContext, useContext, useId, useLayoutEffect, useRef, useState, type ReactNode } from 'react';
import { EditorContent, NodeViewWrapper, ReactNodeViewRenderer, useEditor, useEditorState, type NodeViewProps } from '@tiptap/react';
import { getMarkRange, type JSONContent, type Range } from '@tiptap/core';
import { Slice } from '@tiptap/pm/model';
import type { MarkdownStorage } from 'tiptap-markdown';
import { Link as LinkIcon } from 'lucide-react';
import type { PhrasingContent } from 'mdast';
import { citationSyntax, sortCitationIds, type ArticleReference } from '@/lib/citations';
import { markerNoteContent, type MarkerNoteFormat } from '@/lib/marker-note';
import { snomedLinkId, type terminologyMatcher } from '@/lib/terminology';
import InlineFormatButtons from './InlineFormatButtons';
import LinkDialog from './LinkDialog';
import LinkHoverPopup from './LinkHoverPopup';
import { Citation } from './extensions/Citation';
import { markerNoteDocument, markerNoteExtensions } from './extensions/MarkerNote';
import { updateSnomedMappings } from './extensions/SnomedMappings';

function displayNode(node: PhrasingContent, key: number, numbers: ReadonlyMap<string, number>): ReactNode {
  switch (node.type) {
    case 'text':
      return node.data?.markerCitationIds
        ? <sup key={key}>[{sortCitationIds(node.data.markerCitationIds, numbers).map(id => numbers.get(id) ?? `@${id}`).join(', ')}]</sup>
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
    [{sortCitationIds(ids, numbers).map(id => numbers.get(id) ?? `@${id}`).join(', ')}]
  </NodeViewWrapper>;
}

const NoteCitation = Citation.extend({
  addProseMirrorPlugins() { return []; },
  addNodeView() { return ReactNodeViewRenderer(NoteCitationView, { as: 'span' }); },
});

export default function MarkerNoteEditor({ label, text, format, onChange, references, numbers, matcher }: {
  label: string;
  text: string;
  format?: MarkerNoteFormat;
  onChange: (text: string, format?: MarkerNoteFormat) => void;
  references: ArticleReference[];
  numbers: ReadonlyMap<string, number>;
  matcher: ReturnType<typeof terminologyMatcher>;
}) {
  const id = useId();
  const editorContainerRef = useRef<HTMLDivElement>(null);
  const [initialContent] = useState(() => markerNoteDocument(text, format));
  const [linkDialog, setLinkDialog] = useState<{ initialUrl: string; selectedText?: string; range: Range } | null>(null);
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
    selector: ({ editor }) => ({ bold: editor?.isActive('bold'), italic: editor?.isActive('italic'), link: editor?.isActive('link') }),
  });
  useLayoutEffect(() => {
    if (editor) updateSnomedMappings(editor, matcher);
  }, [editor, matcher]);

  function insertCitation(id: string) {
    if (!editor || !references.some(reference => reference.id === id)) return;
    const { to, empty } = editor.state.selection;
    const content: JSONContent[] = [{ type: 'citation', attrs: { ids: [id] } }];
    if (!empty) content.unshift({ type: 'text', text: ' ' });
    editor.chain().insertContentAt(to, content).focus().run();
  }

  function openLinkDialog() {
    if (!editor) return;
    const { from, to, $from, $to } = editor.state.selection;
    const href: string | undefined = editor.getAttributes('link').href;
    const mark = href ? getMarkRange($from, editor.schema.marks.link, { href }) : undefined;
    const existing = mark && to <= mark.to ? mark : undefined;
    const range = existing ?? { from, to };
    const text = editor.state.doc.textBetween(range.from, range.to);
    const selectedText = $from.sameParent($to) && text.length === range.to - range.from ? text : undefined;
    const initialUrl = existing ? href ?? '' : '';
    setLinkDialog({ initialUrl, selectedText, range });
  }

  function closeLinkDialog() {
    setLinkDialog(null);
    editor?.commands.focus();
  }

  function insertLink(id: string, term: string) {
    if (!editor || !linkDialog || !/^\d+$/.test(id)) return;
    const href = `snomed:${id}`;
    const { range, selectedText } = linkDialog;
    if (selectedText) {
      editor.chain().setTextSelection(range).setLink({ href }).run();
    } else {
      editor.commands.insertContentAt(range.to, { type: 'text', text: term, marks: [{ type: 'link', attrs: { href } }] });
    }
    closeLinkDialog();
  }

  function removeLink() {
    if (!editor || !linkDialog) return;
    editor.chain().setTextSelection(linkDialog.range).unsetLink().run();
    closeLinkDialog();
  }

  return (
    <div>
      <span className="block font-medium" id={id}>{label}</span>
      <div className="mt-1 flex flex-wrap items-center gap-1" role="group" aria-label="Marker formatting">
        <InlineFormatButtons onBold={() => editor?.chain().focus().toggleBold().run()}
          onItalic={() => editor?.chain().focus().toggleItalic().run()} bold={active?.bold ?? false} italic={active?.italic ?? false} />
        <button type="button" title="Insert / Edit Link" aria-label="Insert / Edit Link" aria-haspopup="dialog" aria-pressed={active?.link ?? false}
          className="rounded p-1.5 text-foreground-muted hover:bg-border/60 hover:text-foreground aria-pressed:bg-border aria-pressed:text-foreground-strong"
          onMouseDown={event => event.preventDefault()} onClick={openLinkDialog}>
          <LinkIcon className="h-4 w-4" />
        </button>
        <select aria-label="Insert citation" value="" disabled={!references.length}
          className="max-w-full rounded border border-border bg-surface p-1 text-sm"
          onChange={event => insertCitation(event.target.value)}>
          <option value="" disabled>Insert citation</option>
          {references.map(reference => <option key={reference.id} value={reference.id}>{reference.id} · {reference.text}</option>)}
        </select>
      </div>
      <div className="relative mt-1" ref={editorContainerRef}>
        <CitationNumbers.Provider value={numbers}>
          <EditorContent editor={editor} />
        </CitationNumbers.Provider>
        <LinkHoverPopup editor={editor} containerRef={editorContainerRef} editable={false} positionWithinContainer />
      </div>
      {linkDialog && <LinkDialog candidateDropdown inline={{
        initialUrl: linkDialog.initialUrl,
        selectedText: linkDialog.selectedText,
        onInsertConcept: insertLink,
        onRemove: removeLink,
      }} onClose={closeLinkDialog} />}
    </div>
  );
}
