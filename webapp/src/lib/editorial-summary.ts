import { readArticleFrontmatter } from './article-frontmatter';
import { dashboardMetadata } from './editorial-index';
import { editorialCollection } from './editorial-collection-hubs';
import { assertContainerFrontmatter, parseArticleDocument } from './article-document';

export function draftSummary(path: string, text: string) {
  // Give gray-matter just the frontmatter so it does not copy the Markdown body.
  const closing = /^---\r?\n/.test(text) ? text.indexOf('\n---', 3) : -1;
  const bodyStart = closing < 0 ? text.length : closing + 4;
  const { data } = readArticleFrontmatter(text.slice(0, bodyStart));
  assertContainerFrontmatter(data);
  const article = { path, data: dashboardMetadata(data) };
  const hub = editorialCollection(article) ? { path, body: parseArticleDocument(text).content } : undefined;
  return { article, hub };
}
