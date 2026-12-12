import MarkdownIt from 'markdown-it';
import { type EditorialArticle, type EditorialCollectionMembership } from './editorial';
import { editorialCollection } from './editorial-collection-hubs';
export { applyEditorialCollections } from './editorial';

const markdown = new MarkdownIt();

/** Read explicit Markdown links in the specified classification sections only. */
export function editorialCollectionMembership(article: EditorialArticle, body: string): EditorialCollectionMembership | undefined {
  const collection = editorialCollection(article);
  if (!collection) return;
  const tokens = markdown.parse(body, {});
  const targets = new Set<string>();
  let inSection = false;
  for (let i = 0; i < tokens.length; i++) {
    const token = tokens[i];
    if (token.type === 'heading_open' && token.tag === 'h1') inSection = false;
    if (token.type === 'heading_open' && token.tag === 'h2') {
      const inline = tokens[i + 1];
      const title = inline.children?.filter(child => child.type === 'text').map(child => child.content).join('') || inline.content;
      inSection = collection.headings.test(title);
    }
    if (!inSection || token.type !== 'inline') continue;
    for (const child of token.children || []) {
      if (child.type !== 'link_open') continue;
      const href = child.attrGet('href') || '';
      const match = /^(?:snomed:(\d+)|\/articles\/([a-z0-9_-]+)\/?(?:\.md)?)$/i.exec(href);
      if (match) targets.add(match[1] || match[2]);
    }
  }
  return { collection: { path: collection.path, type: collection.type }, hubPath: article.path, targets: [...targets] };
}
