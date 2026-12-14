import { Node, createDocument, type Editor } from '@tiptap/core';
import type { Node as ProseMirrorNode } from '@tiptap/pm/model';
import type { MarkdownNodeSpec, MarkdownStorage } from 'tiptap-markdown';
import { parseArticleImagePath } from '@/lib/article-media';
import { parseImageAttribution } from '@/lib/image-attribution';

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
  if (JSON.stringify(current) !== JSON.stringify(imageSnapshot(parsed))) throw new Error('An image cannot be saved without changing its source, display size, alternative text, or caption.');
}
