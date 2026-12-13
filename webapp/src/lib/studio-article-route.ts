import { editorialDirectory, isEditorialDraftPath } from './editorial-index';

/** URLs omit the extension; Git paths and editorial identifiers retain it. */
export function studioArticleHref(filePath: string) {
  return `/studio/${filePath.replace(/\.md$/, '')}`;
}

export function studioArticleFilePath(slug: string[]): string | null {
  if (slug.length !== 2 || slug[0] !== editorialDirectory) return null;
  const path = `${editorialDirectory}/${slug[1]}.md`;
  return isEditorialDraftPath(path) ? path : null;
}
