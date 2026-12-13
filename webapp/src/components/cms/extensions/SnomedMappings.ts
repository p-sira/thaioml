import { Extension, type Editor } from '@tiptap/core';
import type { Node } from '@tiptap/pm/model';
import { Plugin, PluginKey } from '@tiptap/pm/state';
import { Decoration, DecorationSet } from '@tiptap/pm/view';
import { terminologyMatcher } from '@/lib/terminology';

type Matcher = ReturnType<typeof terminologyMatcher>;
type MappingState = { matcher: Matcher; decorations: DecorationSet };
const key = new PluginKey<MappingState>('snomedMappings');

function decorate(doc: Node, matcher: Matcher) {
  if (!matcher) return DecorationSet.empty;
  const decorations: Decoration[] = [];
  doc.descendants((node, pos) => {
    if (node.type.name === 'heading' || node.type.spec.code) return false;
    if (!node.isText || node.marks.some(mark => mark.type.name === 'link' || mark.type.spec.code)) return;
    for (const { phrase, key, start, id, label } of matcher(node.text!)) {
      decorations.push(Decoration.inline(pos + start, pos + start + phrase.length, {
        class: 'editor-mapped-term',
        'data-snomed-mapping': key,
        'data-snomed-id': id,
        'data-snomed-label': label,
        title: label ? `${label} (SNOMED CT ${id})` : `SNOMED CT ${id}`,
      }));
    }
  });
  return DecorationSet.create(doc, decorations);
}

export const SnomedMappings = Extension.create({
  name: 'snomedMappings',
  addProseMirrorPlugins() {
    return [new Plugin<MappingState>({
      key,
      state: {
        init: () => ({ matcher: undefined, decorations: DecorationSet.empty }),
        apply(transaction, previous) {
          const update = transaction.getMeta(key) as { matcher: Matcher } | undefined;
          if (!update && !transaction.docChanged) return previous;
          const matcher = update ? update.matcher : previous.matcher;
          return { matcher, decorations: decorate(transaction.doc, matcher) };
        },
      },
      props: { decorations: state => key.getState(state)?.decorations },
    })];
  },
});

export function updateSnomedMappings(editor: Editor, matcher: Matcher) {
  editor.view.dispatch(editor.state.tr.setMeta(key, { matcher }).setMeta('addToHistory', false));
}
