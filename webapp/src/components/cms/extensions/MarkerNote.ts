import type { JSONContent } from '@tiptap/core';
import { HardBreak } from '@tiptap/extension-hard-break';
import { Paragraph } from '@tiptap/extension-paragraph';
import StarterKit from '@tiptap/starter-kit';
import { Markdown, type MarkdownNodeSpec } from 'tiptap-markdown';
import { markerNoteContent, type MarkerNoteFormat } from '@/lib/marker-note';
import { snomedLinkId } from '@/lib/terminology';
import { SnomedMappings } from './SnomedMappings';

const NoteParagraph = Paragraph.extend({
  addStorage() {
    const markdown: MarkdownNodeSpec = {
      serialize(state, node, parent, index) {
        state.renderInline(node, false);
        if (index + 1 < parent.childCount) state.write('\n');
      },
    };
    return { markdown };
  },
});

const NoteBreak = HardBreak.extend({
  addStorage() {
    const markdown: MarkdownNodeSpec = {
      serialize(state) { state.write('\n'); },
    };
    return { markdown };
  },
});

export const markerNoteExtensions = [
  StarterKit.configure({
    blockquote: false, bulletList: false, codeBlock: false, dropcursor: false, gapcursor: false,
    hardBreak: false, heading: false, horizontalRule: false, listItem: false, listKeymap: false,
    orderedList: false, paragraph: false, strike: false, underline: false, trailingNode: false,
    link: {
      openOnClick: false, autolink: false, linkOnPaste: false,
      isAllowedUri: url => Boolean(snomedLinkId(url)),
      HTMLAttributes: { class: 'text-accent underline' },
    },
  }),
  NoteParagraph,
  NoteBreak,
  Markdown.configure({ html: false }),
  SnomedMappings,
];

export function markerNoteDocument(text: string, format?: MarkerNoteFormat): JSONContent {
  function inline(nodes: ReturnType<typeof markerNoteContent>, marks: NonNullable<JSONContent['marks']> = []): JSONContent[] {
    return nodes.flatMap((node): JSONContent[] => {
      switch (node.type) {
        case 'text': {
          if (node.data?.markerCitationIds) return [{ type: 'citation', attrs: { ids: node.data.markerCitationIds }, marks }];
          return node.value.split(/\r\n?|\n/).flatMap((line, index): JSONContent[] => [
            ...(index ? [{ type: 'hardBreak', marks }] : []),
            ...(line ? [{ type: 'text', text: line, marks }] : []),
          ]);
        }
        case 'inlineCode':
          return [{ type: 'text', text: node.value, marks: [...marks, { type: 'code' }] }];
        case 'link':
          return inline(node.children, [...marks, { type: 'link', attrs: { href: node.url } }]);
        case 'emphasis':
        case 'strong':
          return inline(node.children, [...marks, { type: node.type === 'strong' ? 'bold' : 'italic' }]);
        default:
          return [];
      }
    });
  }
  return { type: 'doc', content: [{ type: 'paragraph', content: inline(markerNoteContent(text, format)) }] };
}
