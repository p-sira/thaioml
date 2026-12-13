/** Search only explicit, nonempty string aliases from article metadata. */
export function articleSynonyms(value: unknown): string[] {
  if (!Array.isArray(value)) return [];
  return [...new Set(value.filter((item): item is string => typeof item === 'string')
    .map(item => item.trim()).filter(Boolean))];
}

/** Writes require an optional array of nonblank strings. */
export function validateArticleSynonyms(value: unknown): value is string[] | undefined {
  return value === undefined || Array.isArray(value) && value.every(item => typeof item === 'string' && item.trim().length > 0);
}
