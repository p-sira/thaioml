import { Node, createDocument, type Editor } from '@tiptap/core';
import type { Node as ProseMirrorNode } from '@tiptap/pm/model';
import type { MarkdownNodeSpec, MarkdownStorage } from 'tiptap-markdown';
import { parseMediaPath } from '@/lib/article-media';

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
    if (!parseMediaPath(src)) return ['span', { 'data-media-src': src, alt, title, class: 'editor-image-placeholder' }, 'Unmanaged image: ' + alt];
    return ['img', { src, alt, title, loading: 'lazy', referrerpolicy: 'no-referrer', class: 'editor-media-image' }];
  },
  addStorage() { return { markdown }; },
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
  if (JSON.stringify(current) !== JSON.stringify(imageSnapshot(parsed))) throw new Error('An image cannot be saved without changing its source, alternative text, or caption.');
}
