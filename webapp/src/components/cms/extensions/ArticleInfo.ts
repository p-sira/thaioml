import { Node, createDocument, type Editor } from '@tiptap/core';
import type { Node as ProseMirrorNode } from '@tiptap/pm/model';
import type { MarkdownNodeSpec, MarkdownStorage } from 'tiptap-markdown';
import { articleInfoKind, articleInfoMarkers, articleInfoMarkdown } from '@/lib/article-info';

const markdown: MarkdownNodeSpec = {
  serialize(state, node) { state.write(articleInfoMarkdown(node.attrs.kind, node.attrs.explanation, node.attrs.format)); },
  parse: {},
};

export const ArticleInfo = Node.create({
  name: 'articleInfo',
  inline: true,
  group: 'inline',
  atom: true,
  addAttributes() {
    return {
      // Retain the stored kind so round trips preserve existing draft revisions.
      kind: { default: 'information', parseHTML: element => element.getAttribute('data-article-info') },
      explanation: { default: '', parseHTML: element => element.getAttribute('data-info-text')?.trim() },
      format: { default: null, parseHTML: element => element.getAttribute('data-note-format') === 'markdown' ? 'markdown' : null },
    };
  },
  parseHTML() {
    return [{ tag: 'span[data-article-info][data-info-text]', getAttrs: element =>
      typeof element !== 'string' && articleInfoKind(element.getAttribute('data-article-info')) && element.getAttribute('data-info-text')?.trim() ? null : false }];
  },
  renderHTML({ node }) {
    const { kind, explanation, format } = node.attrs;
    const marker = articleInfoMarkers[articleInfoKind(kind) ?? 'information'];
    return ['span', { class: 'article-info-marker', 'data-article-info': kind, 'data-info-text': explanation,
      ...(format ? { 'data-note-format': format } : {}),
      role: 'button', tabindex: '0', 'aria-label': marker.label, 'aria-haspopup': 'dialog',
      title: `${marker.label}: ${explanation}` }, marker.symbol];
  },
  addStorage() { return { markdown }; },
});

function infoSnapshot(doc: ProseMirrorNode) {
  const notes: { kind: string; explanation: string; format: string | null }[] = [];
  doc.descendants(node => {
    if (node.type.name === 'articleInfo') notes.push({ kind: node.attrs.kind, explanation: node.attrs.explanation, format: node.attrs.format });
  });
  return notes;
}

export function validateArticleInfoRoundTrip(editor: Editor, body: string) {
  const current = infoSnapshot(editor.state.doc);
  if (!current.length) return;
  const storage = editor.storage as unknown as { markdown: MarkdownStorage & { parser: { parse(content: string): string } } };
  const parsed = createDocument(storage.markdown.parser.parse(body), editor.schema);
  if (JSON.stringify(current) !== JSON.stringify(infoSnapshot(parsed))) throw new Error('An information marker cannot be saved without changing its explanation.');
}
