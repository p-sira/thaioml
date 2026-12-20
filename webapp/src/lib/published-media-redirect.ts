import publishedMedia from '../../.source/media.json';

const published = new Set<string>(publishedMedia);

/** Only exact paths verified at build time are public. Revisions always require Studio authorization. */
export function publishedMediaRedirect(path: string, search: URLSearchParams) {
  if (search.has('revision') || !published.has(path)) return;
  return new Response(null, {
    status: 302,
    headers: { Location: path.slice('/api'.length), 'Cache-Control': 'public, max-age=3600' },
  });
}
