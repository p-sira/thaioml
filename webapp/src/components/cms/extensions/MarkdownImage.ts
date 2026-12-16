import { Node, createDocument, type Editor } from '@tiptap/core';
import { DOMSerializer, type Node as ProseMirrorNode } from '@tiptap/pm/model';
import { Plugin } from '@tiptap/pm/state';
import { Decoration, DecorationSet } from '@tiptap/pm/view';
import type { MarkdownNodeSpec, MarkdownStorage } from 'tiptap-markdown';
import { parseArticleImagePath } from '@/lib/article-media';
import { parseImageAttribution } from '@/lib/image-attribution';
import { watchFigureImage, wrapFigureImage } from '@/lib/figure-loading';

const markdown: MarkdownNodeSpec = {
  serialize(state, node) {
    const { src, alt, title } = node.attrs;
    const escape = (text: string) => text.replace(/[\\"]/g, '\\$&').replace(/[\r\n]+/g, ' ');
    state.write(`![${state.esc(alt || '')}](${src.replace(/[()]/g, '\\$&')}${title ? ' "' + escape(title) + '"' : ''})`);
  },
  parse: {},
};
export const MarkdownImage = Node.create({
  name: 'image',
  inline: true,
  group: 'inline',
  atom: true,
  draggable: true,
  addAttributes() {
    return {
      src: { default: '', parseHTML: element => element.getAttribute('data-media-src') || element.getAttribute('src') || '' },
      alt: { default: '' },
      title: { default: '' },
    };
  },
  parseHTML() { return [{ tag: 'img[src]' }, { tag: 'span[data-media-src]' }]; },
  renderHTML({ node }) {
    const { src, alt, title } = node.attrs;
    const media = parseArticleImagePath(src);
    if (!media) return ['span', { 'data-media-src': src, alt, title, class: 'editor-image-placeholder' }, 'Unmanaged image: ' + alt];
    const image = ['img', { src: media.path, alt, loading: 'lazy', referrerpolicy: 'no-referrer' }] as const;
    const caption = parseImageAttribution(title || '')?.caption ?? title;
    return ['span', { 'data-media-src': src, 'data-image-size': media.size, alt, title, class: 'article-media editor-media-image' },
      image, ...(caption ? [['span', { class: 'article-media-caption' }, caption] as const] : [])];
  },
  addNodeView() {
    return ({ node }) => {
      const dom = DOMSerializer.renderSpec(document, node.type.spec.toDOM!(node)).dom as HTMLElement;
      const image = dom.querySelector('img');
      const destroy = image ? watchFigureImage(wrapFigureImage(image)) : undefined;
      return { dom, destroy, ignoreMutation: () => true };
    };
  },
  addStorage() { return { markdown }; },
  addProseMirrorPlugins() {
    return [new Plugin({
      props: {
        decorations(state) {
          const decorations: Decoration[] = [];
          state.doc.descendants((node, pos) => {
            if (node.type.name !== 'paragraph') return;
            let hasImage = false;
            let fullWidth = false;
            let figureOnly = true;
            node.forEach(child => {
              if (child.isText && !child.text?.trim()) return;
              const media = child.type.name === 'image' && !child.marks.length && parseArticleImagePath(child.attrs.src);
              if (!media) figureOnly = false;
              else {
                hasImage = true;
                fullWidth ||= media.size === 'full';
              }
            });
            if (hasImage && figureOnly) decorations.push(Decoration.node(pos, pos + node.nodeSize, {
              class: 'article-media-row editor-figure-paragraph' + (fullWidth ? ' editor-figure-full' : ''),
            }));
            return false;
          });
          return DecorationSet.create(state.doc, decorations);
        },
      },
    })];
  },
});
export function imageSnapshot(doc: ProseMirrorNode) {
  const images: { src: string; alt: string; title: string }[] = [];
  doc.descendants(node => {
    if (node.type.name === 'image') images.push({ src: node.attrs.src, alt: node.attrs.alt || '', title: node.attrs.title || '' });
  });
  return images;
}
export function validateMarkdownImageRoundTrip(editor: Editor, body: string) {
  const current = imageSnapshot(editor.state.doc);
  const storage = editor.storage as unknown as { markdown: MarkdownStorage & { parser: { parse(content: string): string } } };
  const parsed = createDocument(storage.markdown.parser.parse(body), editor.schema);
  if (JSON.stringify(current) !== JSON.stringify(imageSnapshot(parsed))) throw new Error('An image cannot be saved without changing its source, display size, alternative text, or caption.');
}
