export type SearchManifest = { titles: string; terms: string[]; passages: string[] };
export type Title = { id: string; url: string; title: string; aliases: string[] };
export type Postings = Record<string, [id: string, score: number][]>;
export type Passages = Record<string, [anchor: string, content: string][]>;

const thai = new Intl.Segmenter('th', { granularity: 'word' });

export function searchTerms(text: string) {
  const words = text.toLowerCase().match(/[\p{L}\p{N}\p{M}]+/gu) ?? [];
  return words.flatMap(word => /\p{Script=Thai}/u.test(word)
    ? Array.from(thai.segment(word), part => part.segment) : word);
}

// Stable buckets keep additions and removals local to the affected shards.
export function bucket(key: string, count: number) {
  let hash = 0;
  for (let i = 0; i < key.length; i++) hash = (Math.imul(hash, 31) + key.charCodeAt(i)) >>> 0;
  return hash % count;
}
