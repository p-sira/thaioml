import MarkdownIt from 'markdown-it';

export const articleInfoMarkers = {
  'institution-dependent': { label: 'Institution dependent', symbol: 'i' },
  'additional-information': { label: 'Additional information', symbol: 'i' },
  mnemonic: { label: 'Mnemonic', symbol: '⚡' },
} as const;

export type ArticleInfoKind = keyof typeof articleInfoMarkers;

export function isArticleInfoKind(value: unknown): value is ArticleInfoKind {
  return typeof value === 'string' && Object.hasOwn(articleInfoMarkers, value);
}

const { escapeHtml, unescapeAll } = new MarkdownIt().utils;

/** A restricted inline span, shared by the Markdown renderer and Studio. */
export function articleInfoMarkdown(kind: ArticleInfoKind, explanation: string) {
  const text = escapeHtml(explanation.replace(/\s+/g, ' ').trim()).replace(/\|/g, '&#124;');
  return `<span data-article-info="${kind}" data-info-text="${text}">${articleInfoMarkers[kind].symbol}</span>`;
}

export function parseArticleInfoOpening(source: string) {
  const match = /^<span data-article-info="([a-z-]+)" data-info-text="([^"<>\r\n]*)">$/.exec(source);
  if (!match || !isArticleInfoKind(match[1])) return;
  // Decode HTML entities only; backslashes in an explanation are literal.
  const explanation = match[2].replace(/&(?:#[xX][\da-fA-F]+|#\d+|[a-zA-Z][a-zA-Z\d]*);/g, entity => unescapeAll(entity)).trim();
  if (explanation) return { kind: match[1], explanation };
}
