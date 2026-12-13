import { ArticleInputError } from './article-input-error';
/** Shared, browser-safe terminology validation. IDs are always strings. */
export function conceptId(value: unknown): string | undefined {
  return typeof value === 'string' && /^\d+$/.test(value.trim()) ? value.trim() : undefined;
}

export function snomedLinkId(url: string): string | undefined {
  const match = /^snomed:(?:\/\/)?(\d+)$/i.exec(url);
  return match?.[1];
}

export function terminologyLinks(value: unknown): Record<string, string> {
  if (value === undefined) return {};
  if (!value || typeof value !== 'object' || Array.isArray(value)) {
    throw new ArticleInputError('snomed_links must be a phrase-to-string map.');
  }
  const links: Record<string, string> = Object.create(null);
  for (const [phrase, target] of Object.entries(value)) {
    if (!phrase.trim() || typeof target !== 'string' || !conceptId(target.split('|')[0])) {
      throw new ArticleInputError(`Invalid terminology mapping: ${phrase}.`);
    }
    links[phrase] = target;
  }
  return links;
}

/** Compile once per mapping change; both Studio and publication match exact text nodes. */
export function terminologyMatcher(value: unknown, ownConcept: unknown) {
  const links = terminologyLinks(value);
  const ownId = conceptId(String(ownConcept ?? ''));
  const terms = Object.keys(links).filter(term => conceptId(links[term].split('|')[0]) !== ownId).sort((a, b) => b.length - a.length);
  if (!terms.length) return undefined;
  const escapeRegExp = (text: string) => text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const pattern = new RegExp(`(?<![\\p{L}\\p{N}_])(${terms.map(escapeRegExp).join('|')})(?![\\p{L}\\p{N}_])`, 'gu');
  const targets = new Map(terms.map(phrase => {
    const [rawId, ...labelParts] = links[phrase].split('|');
    return [phrase, { id: conceptId(rawId)!, label: labelParts.join('|').trim() }];
  }));
  return function* (text: string) {
    for (const match of text.matchAll(pattern)) {
      yield { phrase: match[0], start: match.index!, ...targets.get(match[0])! };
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
