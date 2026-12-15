import MarkdownIt from 'markdown-it';
import { ArticleInputError } from './article-input-error';

export type TreatmentDetails = { details: string; referenceIds: string[] };

export const treatmentReferenceIdPattern = /^[A-Za-z0-9][A-Za-z0-9_-]*$/;
const { escapeHtml, unescapeAll } = new MarkdownIt().utils;

/** Plain text with line breaks; never interpret author-supplied details as HTML. */
export function normalizeTreatmentDetails(value: TreatmentDetails): TreatmentDetails {
  if (typeof value?.details !== 'string' || !Array.isArray(value.referenceIds)
    || value.referenceIds.some(id => typeof id !== 'string' || !treatmentReferenceIdPattern.test(id))) {
    throw new ArticleInputError('Invalid treatment details or reference IDs.');
  }
  const details = value.details.replace(/\r\n?/g, '\n').split('\n').map(line => line.trim()).join('\n').trim();
  const referenceIds = [...new Set(value.referenceIds)];
  if (!details || details.length > 4000 || /[\x00-\x08\x0b-\x1f\x7f]/.test(details)) {
    throw new ArticleInputError('Treatment details must contain 1–4000 characters of plain text.');
  }
  if (!referenceIds.length) throw new ArticleInputError('Treatment details need at least one reference.');
  return { details, referenceIds };
}

export function treatmentDetailsMarkdownOpening(value: TreatmentDetails): string {
  const { details, referenceIds } = normalizeTreatmentDetails(value);
  const escaped = escapeHtml(details).replace(/\|/g, '&#124;').replace(/\n/g, '&#10;');
  return `<span data-treatment-details="${escaped}" data-treatment-refs="${referenceIds.join(' ')}">`;
}

export function parseTreatmentDetailsOpening(source: string): TreatmentDetails | undefined {
  const match = /^<span data-treatment-details="([^"<>\r\n]*)" data-treatment-refs="([^"<>\r\n]*)">$/.exec(source);
  if (!match) return;
  // Decode HTML entities only. Backslashes remain literal.
  const details = match[1].replace(/&(?:#[xX][\da-fA-F]+|#\d+|[a-zA-Z][a-zA-Z\d]*);/g, entity => unescapeAll(entity));
  try {
    return normalizeTreatmentDetails({ details, referenceIds: match[2].split(' ') });
  } catch {
    return;
  }
}
