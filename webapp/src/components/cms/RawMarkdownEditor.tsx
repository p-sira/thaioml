import { useLayoutEffect, useRef } from 'react';
import { Compartment, EditorState, Transaction } from '@codemirror/state';
import { EditorView, keymap, lineNumbers, highlightActiveLineGutter } from '@codemirror/view';
import { defaultKeymap, history, historyKeymap, indentWithTab } from '@codemirror/commands';
import { HighlightStyle, syntaxHighlighting } from '@codemirror/language';
import { markdown, markdownKeymap, markdownLanguage } from '@codemirror/lang-markdown';
import { tags } from '@lezer/highlight';
import { scrollWithinPane } from './editor-scroll';

const highlighting = HighlightStyle.define([
  { tag: tags.heading, color: 'var(--studio-markdown-heading)', fontWeight: 'bold' },
  { tag: tags.strong, fontWeight: 'bold' },
  { tag: tags.emphasis, fontStyle: 'italic' },
  { tag: tags.strikethrough, textDecoration: 'line-through' },
  { tag: [tags.link, tags.url], color: 'var(--studio-markdown-link)', textDecoration: 'underline' },
  { tag: [tags.monospace, tags.atom, tags.string], color: 'var(--studio-markdown-code)' },
  { tag: [tags.tagName, tags.attributeName], color: 'var(--studio-markdown-heading)' },
  { tag: [tags.processingInstruction, tags.punctuation, tags.meta, tags.quote], color: 'var(--md-default-fg-color--light)' },
]);

const theme = EditorView.theme({
  '&': { height: '100%', color: 'var(--md-default-fg-color)', backgroundColor: 'var(--md-default-bg-color)' },
  '&.cm-focused': { outline: 'none' },
  '.cm-scroller': { fontFamily: 'var(--font-geist-mono), monospace', fontSize: '0.875rem', lineHeight: '1.65' },
  '.cm-content': { padding: '1rem 0', caretColor: 'var(--md-default-fg-color)' },
  '.cm-line': { padding: '0 0.75rem' },
  '.cm-gutters': { backgroundColor: 'var(--md-default-bg-color--light)', color: 'var(--md-default-fg-color--light)', border: 'none' },
  '.cm-activeLineGutter': { backgroundColor: 'var(--md-default-bg-color)', color: 'var(--md-default-fg-color)' },
});

function editingAccess(editable: boolean) {
  return [
    EditorState.readOnly.of(!editable),
    EditorView.editable.of(editable),
    ...(editable ? [EditorView.contentAttributes.of({ 'aria-description': 'Tab indents, Shift+Tab outdents. Press Escape then Tab or Shift+Tab to move focus out of the editor.' })] : []),
  ];
}

export default function RawMarkdownEditor({ value, editable, onChange, hidden = false, initialScrollOffset = 0, onViewChange }: {
  value: string;
  editable: boolean;
  onChange: (value: string) => void;
  hidden?: boolean;
  initialScrollOffset?: number;
  onViewChange?: (view: EditorView | null) => void;
}) {
  const host = useRef<HTMLDivElement>(null);
  const view = useRef<EditorView | null>(null);
  const access = useRef(new Compartment());
  const initial = useRef({ value, editable, initialScrollOffset });

  useLayoutEffect(() => {
    if (!host.current) return;
    const instance = new EditorView({
      parent: host.current,
      doc: initial.current.value,
      scrollTo: initial.current.initialScrollOffset > 0 ? EditorView.scrollIntoView(initial.current.initialScrollOffset, { y: 'start', yMargin: 0 }) : undefined,
      extensions: [
        theme, lineNumbers(), highlightActiveLineGutter(), EditorView.lineWrapping,
        EditorView.scrollHandler.of((view, range, options) => {
          // Comment jumps request centering. Keep that scroll inside CodeMirror.
          if (options.y !== 'center') return false;
          // CodeMirror has rendered the target, and is still updating its layout.
          const { node, offset } = view.domAtPos(range.head);
          const target = view.dom.ownerDocument.createRange();
          target.setStart(node, offset);
          target.collapse(true);
          const element = node instanceof Element ? node : node.parentElement;
          const rect = target.getClientRects()[0] ?? element?.closest('.cm-line')?.getBoundingClientRect();
          if (rect) scrollWithinPane(view.scrollDOM, rect, 'center', 'instant');
          return true;
        }),
        history(), markdown({ base: markdownLanguage, addKeymap: false, pasteURLAsLink: false, completeHTMLTags: false }), syntaxHighlighting(highlighting),
        keymap.of([indentWithTab, ...markdownKeymap, ...defaultKeymap, ...historyKeymap]),
        access.current.of(editingAccess(initial.current.editable)),
        EditorView.contentAttributes.of({ 'aria-label': 'Article Markdown', 'aria-multiline': 'true' }),
        EditorView.updateListener.of(update => {
          if (update.docChanged && update.transactions.some(transaction => !transaction.isUserEvent('studio.sync'))) {
            onChange(update.state.doc.toString());
          }
        }),
      ],
    });
    view.current = instance;
    onViewChange?.(instance);
    return () => { instance.destroy(); view.current = null; onViewChange?.(null); };
  }, [onChange, onViewChange]);

  useLayoutEffect(() => {
    const instance = view.current;
    if (!instance) return;
    if (instance.state.doc.toString() !== value) {
      instance.dispatch({ changes: { from: 0, to: instance.state.doc.length, insert: value }, annotations: [Transaction.addToHistory.of(false), Transaction.userEvent.of('studio.sync')] });
    }
  }, [value]);

  useLayoutEffect(() => {
    view.current?.dispatch({ effects: access.current.reconfigure(editingAccess(editable)) });
  }, [editable]);

  return <div ref={host} hidden={hidden} className="flex-1 min-h-0 min-w-0 overflow-hidden [--studio-markdown-heading:var(--color-blue-700)] [--studio-markdown-link:var(--color-violet-700)] [--studio-markdown-code:var(--color-emerald-700)] dark:[--studio-markdown-heading:var(--color-blue-300)] dark:[--studio-markdown-link:var(--color-violet-300)] dark:[--studio-markdown-code:var(--color-emerald-300)]" />;
}
