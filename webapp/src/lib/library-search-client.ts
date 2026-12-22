import type { SortedResult } from 'fumadocs-core/search';
import { bucket, searchTerms, type Passages, type Postings, type SearchManifest, type Title } from './library-search-index';

const directory = '/library-search/';
let manifest: SearchManifest | null | undefined;
// Budget decoded JSON bytes. Parsed object size varies by browser and data shape.
const budget = 2 * 1024 * 1024;
const files = new Map<string, { data: unknown; bytes: number }>();
let cachedBytes = 0;

async function loadManifest(signal?: AbortSignal): Promise<SearchManifest | null> {
  const response = await fetch(directory + 'index.json', { cache: 'no-cache', signal });
  if (response.status === 404) return null;
  if (!response.ok) throw new Error('Could not load the library search index.');
  return response.json();
}

async function loadFile(name: string, signal?: AbortSignal) {
  const cached = files.get(name);
  if (cached) {
    files.delete(name);
    files.set(name, cached);
    return cached.data;
  }
  const response = await fetch(directory + name, { signal });
  if (!response.ok) throw new Error('Could not load a library search file.');
  const buffer = await response.arrayBuffer();
  signal?.throwIfAborted();
  const data = JSON.parse(new TextDecoder().decode(buffer));
  const bytes = buffer.byteLength;
  if (bytes <= budget && !files.has(name)) {
    while (cachedBytes + bytes > budget || files.size >= 48) {
      const oldest = files.keys().next().value!;
      cachedBytes -= files.get(oldest)!.bytes;
      files.delete(oldest);
    }
    files.set(name, { data, bytes });
    cachedBytes += bytes;
  }
  return data;
}

function highlight(text: string, query: string) {
  const offset = text.toLowerCase().indexOf(query);
  if (offset < 0) return text;
  const end = offset + query.length;
  return text.slice(0, offset) + '<mark>' + text.slice(offset, end) + '</mark>' + text.slice(end);
}

async function search(index: SearchManifest, query: string, full: boolean, signal?: AbortSignal) {
  // Share a bucket within this query only. A cancelled query cannot abort its successor.
  const pending = new Map<string, Promise<unknown>>();
  function load<T>(name: string): Promise<T> {
    if (!pending.has(name)) pending.set(name, loadFile(name, signal));
    return pending.get(name) as Promise<T>;
  }
  const titles = await load<Title[]>(index.titles);
  const matches = [];
  for (const page of titles) {
    const values = [page.title, ...page.aliases].map(value => value.toLowerCase());
    const exact = values.indexOf(query);
    const position = exact >= 0 ? exact : values.findIndex(value => value.includes(query));
    if (position < 0) continue;
    const rank = exact >= 0 ? 0 : values[position].startsWith(query) ? 1 : 2;
    matches.push({ page, position, rank });
  }
  matches.sort((a, b) => a.rank - b.rank || a.position - b.position);
  const results: SortedResult[] = [];
  const seen = new Set<string>();
  for (const { page: { id, url, title, aliases }, position } of matches.slice(0, 30)) {
    seen.add(id);
    results.push({ id, url, type: 'page', content: highlight(title, query) });
    if (position) results.push({ id: id + '-alias', url, type: 'text', content: highlight(aliases[position - 1], query) });
  }
  if (results.length && !full) return { results, more: true };

  const words = [...new Set(searchTerms(query))];
  const lists = await Promise.all(words.map(async word => {
    const postings = await load<Postings>(index.terms[bucket(word, index.terms.length)]);
    return new Map(Object.hasOwn(postings, word) ? postings[word] : []);
  }));
  const ranked = titles.filter(page => !seen.has(page.id) && lists.length && lists.every(list => list.has(page.id)))
    .map(page => ({ page, score: lists.reduce((sum, list) => sum + Math.log1p(list.get(page.id)!), 0) }))
    .sort((a, b) => b.score - a.score).slice(0, 10);
  const groups = await Promise.all(ranked.map(async ({ page: { id, url, title } }) => {
    const passages = await load<Passages>(index.passages[bucket(id, index.passages.length)]);
    const group: SortedResult[] = [{ id, url, type: 'page', content: title }];
    const blocks = passages[id].map(([anchor, text]) => {
      const tokens = new Set(searchTerms(text));
      return { anchor, text, hits: words.filter(word => tokens.has(word)) };
    }).filter(block => block.hits.length).sort((a, b) => b.hits.length - a.hits.length);
    for (const { anchor, text, hits } of blocks.slice(0, 3)) {
      const start = Math.max(0, text.toLowerCase().indexOf(hits[0]) - 65);
      const excerpt = (start ? '…' : '') + text.slice(start, start + 240);
      group.push({ id: id + '-' + group.length, url: anchor ? url + '#' + anchor : url,
        type: 'text', content: highlight(excerpt, hits[0]) });
    }
    return group;
  }));
  return { results: results.concat(...groups), more: false };
}

export async function searchLibrary(query: string, full = false, signal?: AbortSignal) {
  try {
    signal?.throwIfAborted();
    const index = manifest === undefined ? await loadManifest(signal) : manifest;
    signal?.throwIfAborted();
    manifest = index;
    if (index) return await search(index, query.trim().toLowerCase(), full, signal);
    const { staticClient } = await import('fumadocs-core/search/client/orama-static');
    const results = await staticClient({ from: '/search-index.json' }).search(query);
    return { results, more: false };
  } catch (error) {
    // An open tab may outlive a deployment and request a retired shard.
    if (!signal?.aborted) manifest = undefined;
    throw error;
  }
}
