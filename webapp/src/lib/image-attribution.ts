import { ArticleInputError } from './article-input-error';

export const imageLicenses = [
  ...['CC BY', 'CC BY-SA', 'CC BY-NC', 'CC BY-NC-SA', 'CC BY-ND', 'CC BY-NC-ND'].flatMap(name =>
    ['4.0', '3.0', '2.5', '2.0', '1.0'].map(version => `${name} ${version}`)),
  'CC0 1.0', 'Public domain',
];
export const otherImageLicense = 'Other documented permission';
export type ImageAttribution = { caption: string; creator: string; source: string; license: string; notes: string };
export const emptyImageAttribution: ImageAttribution = { caption: '', creator: '', source: '', license: '', notes: '' };

const fieldSeparator = /; (?:Creator|Source|License|Notes):/;
const normalizedField = (value: string) => value.trim().replace(/\s+/g, ' ');

export function validImageLicense(license: string) {
  return imageLicenses.includes(license) || (license.startsWith(`${otherImageLicense}: `) && Boolean(license.slice(otherImageLicense.length + 2).trim()));
}

/** Keep the standard Markdown image title readable and independently editable. */
export function formatImageAttribution(input: ImageAttribution) {
  const { caption, creator, source, license, notes } = Object.fromEntries(Object.entries(input).map(([key, value]) => [key, normalizedField(value)])) as ImageAttribution;
  if (!caption || !creator || !source || !validImageLicense(license)) {
    throw new ArticleInputError('Images require a caption, creator, source and explicit license or documented permission.');
  }
  if ([caption, creator, source, license, notes].some(value => fieldSeparator.test(value))) {
    throw new ArticleInputError('Enter attribution fields separately, without embedded field labels.');
  }
  const title = `${caption}; Creator: ${creator}; Source: ${source}; License: ${license}${notes ? `; Notes: ${notes}` : ''}`;
  if (title.length > 2000) throw new ArticleInputError('Image attribution must be at most 2000 characters.');
  return title;
}

export function parseImageAttribution(title: string): ImageAttribution | null {
  if (title.length > 2000) return null;
  const match = /^(.+?); Creator: (.+?); Source: (.+?); License: (.+?)(?:; Notes: (.+))?$/.exec(title);
  if (!match) return null;
  const fields = { caption: match[1], creator: match[2], source: match[3], license: match[4], notes: match[5] ?? '' };
  try { return formatImageAttribution(fields) === title ? fields : null; } catch { return null; }
}

/** Existing imported figures used prose captions ending in a named license. */
export function legacyImageLicense(title: string) {
  if (title.includes('; Creator:') || title.includes('; License:')) return '';
  for (const license of imageLicenses) {
    const marker = `; ${license}`;
    const index = title.indexOf(marker);
    if (index > 0 && title.slice(0, index).trim() && /^(?:$|[.;(\s])/.test(title.slice(index + marker.length))) return license;
  }
  return '';
}
