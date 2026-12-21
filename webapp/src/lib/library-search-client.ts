import { staticClient } from 'fumadocs-core/search/client/orama-static';
import { fetchClient } from 'fumadocs-core/search/client/fetch';

const assetDirectory = '/library-search';
type LibrarySearchClient = ReturnType<typeof staticClient>;
let client: Promise<LibrarySearchClient> | undefined;

async function loadClient(): Promise<LibrarySearchClient> {
  if (typeof DecompressionStream === 'undefined') return fetchClient({ api: '/api/search' });
  const manifest = await fetch(`${assetDirectory}/index.json`, { cache: 'no-cache' });
  // A plain Next.js build serves the original prerendered index.
  if (manifest.status === 404) {
    return staticClient({ from: '/search-index.json' });
  }
  if (!manifest.ok) throw new Error('Could not load the library search index.');
  const parts: string[] = await manifest.json();
  const chunks = await Promise.all(parts.map(async part => {
    const response = await fetch(`${assetDirectory}/${part}`);
    if (!response.ok) throw new Error('Could not download the library search index.');
    return response.arrayBuffer();
  }));
  const stream = new Blob(chunks).stream().pipeThrough(new DecompressionStream('gzip'));
  const index = await new Response(stream, { headers: { 'Content-Type': 'application/json' } }).blob();
  const from = URL.createObjectURL(index);
  const search = staticClient({ from }).search;
  return {
    async search(query) {
      try {
        return await search(query);
      } finally {
        URL.revokeObjectURL(from);
      }
    },
  };
}

export async function searchLibrary(query: string) {
  client ??= loadClient().catch(error => {
    client = undefined;
    throw error;
  });
  return (await client).search(query);
}
