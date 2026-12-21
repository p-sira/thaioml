import { editorialDirectory, isEditorialDraftPath } from './editorial-index';
import { libraryOrigin } from './article-preview';

/** URLs omit the extension; Git paths and editorial identifiers retain it. */
export function studioArticleHref(filePath: string) {
  return `/studio/${filePath.replace(/\.md$/, '')}`;
}

export function studioRevisionHref(publishedPath: string) {
  return `${studioArticleHref(publishedPath.replace(/^articles\//, `${editorialDirectory}/`))}?revise=1`;
}

export function studioNewArticleHref(concept: { id: string; label: string }, title = concept.label) {
  const slug = concept.label.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/(^-|-$)+/g, '');
  return `${studioArticleHref(`${editorialDirectory}/${slug || 'article'}-${concept.id}.md`)}?title=${encodeURIComponent(title)}&snomed_id=${concept.id}`;
}

export function studioArticleFilePath(slug: string[]): string | null {
  if (slug.length !== 2 || slug[0] !== editorialDirectory) return null;
  const path = `${editorialDirectory}/${slug[1]}.md`;
  return isEditorialDraftPath(path) ? path : null;
}

export function studioLinkedArticleHref(href: string | undefined) {
  if (!href || href.startsWith('#') || href.startsWith('?')) return;
  try {
    const url = new URL(href, `${libraryOrigin}/articles/`);
    if (url.origin !== libraryOrigin || url.username || url.password) return;
    const match = /^\/articles\/([^/]+)\/?$/.exec(url.pathname);
    if (!match) return;
    const filePath = studioArticleFilePath([editorialDirectory, match[1].replace(/\.md$/, '')]);
    if (!filePath) return;
    url.searchParams.set('linked', '1');
    return `${studioArticleHref(filePath)}${url.search}${url.hash}`;
  } catch {
    return;
  }
}
