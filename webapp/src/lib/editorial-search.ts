export const MAX_EDITORIAL_QUERY_LENGTH = 160;

export function normalizeEditorialSearch(value: string) {
  return value.toLowerCase().replace(/[-\s]+/g, ' ').trim();
}

// Each shard stores a 2048-bit Bloom filter of its searchable trigrams.
// False positives cost a shard read. Exact matching still happens in the browser.
const bytes = 256;

function trigramBits(value: string) {
  const bits = new Set<number>();
  for (let i = 2; i < value.length; i++) {
    const hash = Math.imul(value.charCodeAt(i - 2), 73856093)
      ^ Math.imul(value.charCodeAt(i - 1), 19349663)
      ^ Math.imul(value.charCodeAt(i), 83492791);
    bits.add(hash & (bytes * 8 - 1));
  }
  return bits;
}

export function editorialSearchFilter(values: string[], hasCollection = false) {
  const filter = new Uint8Array(bytes);
  for (const value of values) {
    for (const bit of trigramBits(normalizeEditorialSearch(value))) {
      filter[bit >> 3] |= 1 << (bit & 7);
    }
  }
  return (hasCollection ? '1' : '0') + Array.from(filter, byte => byte.toString(16).padStart(2, '0')).join('');
}

export function validEditorialSearchFilter(value: unknown): value is string {
  return typeof value === 'string' && value.length === bytes * 2 + 1 && /^[01][\da-f]+$/.test(value);
}

export function editorialSearchCandidates(filters: string[] | undefined, count: number, query: string, start: number, skip: ReadonlySet<number> = new Set()) {
  const bits = filters ? [...trigramBits(query)] : [];
  const pages: number[] = [];
  for (let page = start; page < count && pages.length < 2; page++) {
    if (skip.has(page)) continue;
    const filter = filters?.[page];
    // Collection hubs can establish folder membership for a hit in another shard.
    if (!filter || filter[0] === '1' || bits.every(bit => {
      const nibble = ((bit >> 2) ^ 1) + 1;
      return (parseInt(filter[nibble], 16) & (1 << (bit & 3))) !== 0;
    })) pages.push(page);
  }
  return pages;
}
