import { ArticleInputError } from './article-input-error';
/** Shared, browser-safe terminology validation. IDs are always strings. */
export function conceptId(value: unknown): string | undefined {
  return typeof value === 'string' && /^\d+$/.test(value.trim()) ? value.trim() : undefined;
}

export function articleConceptId(data: { snomed_id?: unknown; id?: unknown }): string | undefined {
  return conceptId(String(data.snomed_id ?? data.id ?? ''));
}

export function normalizeArticleSnomedId(data: Record<string, unknown>) {
  const value = data.snomed_id;
  if (value === null) delete data.snomed_id;
  if (typeof value === 'number' && Number.isSafeInteger(value) && value >= 0) data.snomed_id = String(value);
}

export function snomedLinkId(url: string): string | undefined {
  const match = /^snomed:(?:\/\/)?(\d+)$/i.exec(url);
  return match?.[1];
}

export type TerminologyTarget = string | { target: string; matchCase: boolean };
export type TerminologyLinks = Record<string, TerminologyTarget>;

export function terminologyTarget(value: TerminologyTarget) {
  const target = typeof value === 'string' ? value : value.target;
  const [rawId, ...label] = target.split('|');
  return { target, id: conceptId(rawId)!, label: label.join('|').trim(), matchCase: typeof value === 'string' || value.matchCase };
}

export function mappingTarget(target: string, matchCase: boolean): TerminologyTarget {
  return matchCase ? target : { target, matchCase: false };
}

export function defaultMatchCase(phrase: string): boolean {
  const text = phrase.trim();
  // Short Latin tokens and words with internal capitals may be abbreviations.
  return /^[a-z0-9]{1,3}$/i.test(text) || /(?:^|[^\p{L}\p{N}])\p{Lu}(?=$|[^\p{L}\p{N}])|[\p{L}\p{N}]\p{Lu}/u.test(text);
}

const escapeRegExp = (text: string) => text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const sameIgnoringCase = (a: string, b: string) => new RegExp(`^(?:${escapeRegExp(a)})$`, 'iu').test(b);

export function overlappingMapping(links: TerminologyLinks, phrase: string, matchCase: boolean, except?: string) {
  return Object.keys(links).find(key => key !== except && (key === phrase ||
    (!matchCase || !terminologyTarget(links[key]).matchCase) && sameIgnoringCase(key, phrase)));
}

export function terminologyLinks(value: unknown): TerminologyLinks {
  const links: TerminologyLinks = Object.create(null);
  if (value === undefined) return links;
  if (!value || typeof value !== 'object' || Array.isArray(value)) {
    throw new ArticleInputError('snomed_links must be a phrase-to-target map.');
  }
  for (const [phrase, entry] of Object.entries(value)) {
    const target = typeof entry === 'string' ? entry : entry?.target;
    if (!phrase.trim() || typeof target !== 'string' || !conceptId(target.split('|')[0]) ||
        typeof entry !== 'string' && (typeof entry.matchCase !== 'boolean' || Object.keys(entry).some(key => key !== 'target' && key !== 'matchCase'))) {
      throw new ArticleInputError(`Invalid terminology mapping: ${phrase}.`);
    }
    links[phrase] = entry;
  }
  for (const [phrase, entry] of Object.entries(links)) {
    if (!terminologyTarget(entry).matchCase && overlappingMapping(links, phrase, false, phrase)) {
      throw new ArticleInputError(`Overlapping capitalization mappings: ${phrase}.`);
    }
  }
  return links;
}

/** New suggestions use the same defaults as manual mappings; existing scopes win. */
export function mergeTerminologySuggestions(existing: unknown, suggested: unknown): TerminologyLinks {
  const links = terminologyLinks(existing);
  const suggestions = Object.entries(terminologyLinks(suggested));
  for (const [phrase, entry] of suggestions) {
    const { target, id } = terminologyTarget(entry);
    const matchCase = defaultMatchCase(phrase) || suggestions.some(([other, otherEntry]) =>
      other !== phrase && sameIgnoringCase(phrase, other) && (defaultMatchCase(other) || terminologyTarget(otherEntry).id !== id)) ||
      Boolean(overlappingMapping(links, phrase, false));
    if (!overlappingMapping(links, phrase, matchCase)) links[phrase] = mappingTarget(target, matchCase);
  }
  return links;
}

/** Compile once per mapping change; both Studio and publication match exact text nodes. */
export function terminologyMatcher(value: unknown, ownConcept: unknown) {
  const links = terminologyLinks(value);
  const ownId = conceptId(String(ownConcept ?? ''));
  const terms = Object.entries(links).map(([key, entry]) => ({ key, ...terminologyTarget(entry) }))
    .filter(term => term.id !== ownId).sort((a, b) => b.key.length - a.key.length);
  const groups = [true, false].flatMap(matchCase => {
    const targets = terms.filter(term => term.matchCase === matchCase);
    if (!targets.length) return [];
    const pattern = new RegExp(`(?<![\\p{L}\\p{N}_])(?:${targets.map(term => `(${escapeRegExp(term.key)})`).join('|')})(?![\\p{L}\\p{N}_])`, matchCase ? 'gu' : 'giu');
    return [{ targets, pattern }];
  });
  if (!groups.length) return undefined;
  return function* (text: string) {
    // Merge the two match streams by position and longest phrase, exact case first on ties.
    const streams = groups.map(({ targets, pattern }) => ({ targets, pattern: new RegExp(pattern), next: undefined as RegExpExecArray | null | undefined }));
    let end = 0;
    while (true) {
      let winner: typeof streams[number] | undefined;
      for (const stream of streams) {
        if (stream.next === undefined || stream.next && stream.next.index < end) {
          stream.pattern.lastIndex = end;
          stream.next = stream.pattern.exec(text);
        }
        if (stream.next && (!winner || stream.next.index < winner.next!.index ||
            stream.next.index === winner.next!.index && stream.next[0].length > winner.next![0].length)) winner = stream;
      }
      if (!winner) return;
      const match = winner.next!;
      const { key, id, label } = winner.targets[match.findIndex((value, index) => index > 0 && value !== undefined) - 1];
      end = match.index + match[0].length;
      yield { phrase: match[0], key, start: match.index, id, label };
    }
  };
}

export interface TerminologyConcept {
  id: string;
  label: string;
  article?: string;
  references: { url: string; title: string }[];
}

export type TerminologyIndex = Record<string, TerminologyConcept>;
