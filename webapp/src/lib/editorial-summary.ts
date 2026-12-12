import matter from 'gray-matter';
import { dashboardMetadata } from './editorial-index';
import { editorialCollection } from './editorial-collection-hubs';

export function draftSummary(path: string, text: string) {
  // Give gray-matter just the frontmatter so it does not copy the Markdown body.
  const closing = /^---\r?\n/.test(text) ? text.indexOf('\n---', 3) : -1;
  const bodyStart = closing < 0 ? text.length : closing + 4;
  const { data, content } = matter(text.slice(0, bodyStart), {});
  const article = { path, data: dashboardMetadata(data) };
  const hub = editorialCollection(article) ? {
    path, body: content + text.slice(bodyStart).replace(/^\r?\n|^\r/, ''),
  } : undefined;
  return { article, hub };
}
