import { installCitationRule } from './citation-markdown-rule';
import { articleInfoAt } from './article-info';
import { markerNoteCitationGroups } from './marker-note';
import { ArticleInputError } from './article-input-error';
import MarkdownIt from 'markdown-it';
import type Token from 'markdown-it/lib/token';
import { parseArticleDocument } from './article-document';
import { parseTreatmentDetailsOpening, treatmentReferenceIdPattern, type TreatmentDetails } from './treatment-details';

export interface ArticleReference {
  id: string;
  text: string;
  url?: string;
}

export const referenceIdPattern = treatmentReferenceIdPattern;
export { citationSyntax, installCitationRule } from './citation-markdown-rule';

export const citationMarkdown = new MarkdownIt({ html: true });
installCitationRule(citationMarkdown);

function scanEvidence(markdown: string) {
  const groups: string[][] = [];
  const markerGroups: string[][] = [];
  const treatments: { text: string; value: TreatmentDetails }[] = [];
  if (!markdown.includes('[@') && !/data-(?:treatment-|note-format)/i.test(markdown)) return { groups, markerGroups, treatments };
  const walk = (tokens: Token[]) => {
    const spans: { value?: TreatmentDetails; level: number; text: string }[] = [];
    for (const [index, token] of tokens.entries()) {
      if (token.type === 'thaioml_citation') groups.push(token.meta as string[]);
      const active = spans.find(span => span.value);
      if (active && token.type === 'text') active.text += token.content;
      if (active && ['image', 'code_inline', 'thaioml_citation', 'softbreak', 'hardbreak'].includes(token.type)) {
        throw new ArticleInputError('Select ordinary inline text for treatment details.');
      }
      if (token.type === 'html_inline' || token.type === 'html_block') {
        const reserved = /\bdata-treatment-(?:details|refs)\b/i.test(token.content);
        const annotation = token.type === 'html_inline' ? parseTreatmentDetailsOpening(token.content) : undefined;
        if (reserved && !annotation) throw new ArticleInputError('Invalid treatment details mark.');
        const information = articleInfoAt(tokens, index);
        if (information?.format) {
          const noteGroups = markerNoteCitationGroups(information.explanation);
          groups.push(...noteGroups);
          markerGroups.push(...noteGroups);
        }
        if (annotation) {
          if (active) throw new ArticleInputError('Treatment details marks cannot be nested.');
          groups.push(annotation.referenceIds);
          spans.push({ value: annotation, level: token.level, text: '' });
        } else if (token.type === 'html_inline' && /^<span(?:\s[^]*?)?>$/i.test(token.content)) {
          if (!/\/\s*>$/.test(token.content)) spans.push({ level: token.level, text: '' });
        } else if (token.type === 'html_inline' && /^<\/span\s*>$/i.test(token.content)) {
          const span = spans.pop();
          if (span?.value) {
            if (!span.text.trim() || token.level !== span.level) throw new ArticleInputError('Treatment details require a nonempty, balanced selection.');
            treatments.push({ text: span.text, value: span.value });
          }
        }
      }
      if (token.children && token.type !== 'image') walk(token.children);
    }
    if (spans.some(span => span.value)) throw new ArticleInputError('Unclosed treatment details mark.');
  };
  walk(citationMarkdown.parse(markdown, {}));
  return { groups, markerGroups, treatments };
}

export function citationGroups(markdown: string): string[][] {
  return scanEvidence(markdown).groups;
}

export function markerReferenceGroups(markdown: string): string[][] {
  return scanEvidence(markdown).markerGroups;
}

/** Check that every authored treatment mark survives the rendering pipeline. */
export function treatmentReferenceGroups(markdown: string): string[][] {
  return treatmentDetailsOccurrences(markdown).map(({ value }) => value.referenceIds);
}

/** Source-level semantic snapshot, excluding code examples and literal markup. */
export function treatmentDetailsOccurrences(markdown: string) {
  return scanEvidence(markdown).treatments;
}

export function referenceErrors(value: unknown): string[] {
  if (value === undefined) return [];
  if (!Array.isArray(value)) return ['references must be an array.'];
  const errors: string[] = [];
  const seen = new Set<string>();
  value.forEach((item, index) => {
    const label = `Reference ${index + 1}`;
    if (!item || typeof item !== 'object' || Array.isArray(item)) {
      errors.push(`${label} must be an object.`);
      return;
    }
    if (typeof item.id !== 'string' || !referenceIdPattern.test(item.id)) {
      errors.push(`${label} needs an ID using letters, digits, hyphens or underscores.`);
    } else if (seen.has(item.id)) {
      errors.push(`Duplicate reference ID: ${item.id}.`);
    } else seen.add(item.id);
    if (typeof item.text !== 'string' || !item.text.trim()) errors.push(`${label} needs reference text.`);
    if (item.url !== undefined) {
      try {
        if (typeof item.url !== 'string' || !['https:', 'http:'].includes(new URL(item.url).protocol)) throw new Error();
      } catch { errors.push(`${label} URL must be an absolute HTTP(S) URL.`); }
    }
  });
  return errors;
}

export function citationErrors(references: unknown, groups: string[][]): string[] {
  const errors = referenceErrors(references);
  const ids = new Set(Array.isArray(references) ? references.map(item => item?.id) : []);
  for (const id of new Set(groups.flat())) {
    if (!ids.has(id)) errors.push(`Missing reference: ${id}.`);
  }
  return errors;
}

export function numberReferences(references: ArticleReference[], groups: string[][]): Map<string, number> {
  const ids = [...new Set([...groups.flat(), ...references.map(reference => reference.id)])];
  return new Map(ids.map((id, index) => [id, index + 1]));
}

export function sortCitationIds(ids: readonly string[], numbers: ReadonlyMap<string, number>): string[] {
  return [...ids].sort((a, b) =>
    (numbers.get(a) ?? Number.MAX_SAFE_INTEGER) - (numbers.get(b) ?? Number.MAX_SAFE_INTEGER),
  );
}

export function validateCitationDocument(content: string) {
  const document = parseArticleDocument(content);
  const errors = citationErrors(document.data.references, citationGroups(document.content));
  if (errors.length) throw new ArticleInputError(errors.join('\n'));
  return document;
}
