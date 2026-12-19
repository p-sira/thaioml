export const libraryOrigin = 'https://thaioml.org';

/** Only genuine library article destinations can have an abstract preview. */
export function articlePreviewPath(href: string | undefined, currentPath: string): string | undefined {
  if (!href || href.startsWith('#') || href.startsWith('?')) return;
  try {
    const url = new URL(href, new URL(currentPath, libraryOrigin));
    if (url.origin !== libraryOrigin || url.username || url.password) return;
    const path = url.pathname.replace(/\/$/, '');
    if (!/^\/articles\/[A-Za-z0-9][A-Za-z0-9_-]*$/.test(path)) return;
    if (path === currentPath.replace(/\/$/, '')) return;
    return path;
  } catch {
    return;
  }
}

export function articlePreviewAttributes(
  href: string | undefined,
  currentPath: string,
  lookup: (path: string) => { title: string; abstract?: string } | undefined,
) {
  const path = articlePreviewPath(href, currentPath);
  const article = path && lookup(path);
  if (!article || !article.abstract?.trim()) return {};
  return {
    'data-article-title': article.title,
    'data-article-abstract': article.abstract.trim(),
  };
}
