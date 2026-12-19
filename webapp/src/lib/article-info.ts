import MarkdownIt from 'markdown-it';
import type Token from 'markdown-it/lib/token';
import type { MarkerNoteFormat } from './marker-note';

export const articleInfoMarkers = {
  information: { label: 'Information', symbol: 'i' },
  mnemonic: { label: 'Mnemonic', symbol: '⚡' },
  treatment: { label: 'Treatment details', symbol: '💊' },
} as const;

export type ArticleInfoKind = keyof typeof articleInfoMarkers;
type StoredArticleInfoKind = ArticleInfoKind | 'institution-dependent' | 'additional-information';

export function articleInfoKind(value: unknown): ArticleInfoKind | undefined {
  switch (value) {
    case 'information':
    case 'institution-dependent':
    case 'additional-information':
      return 'information';
    case 'mnemonic':
    case 'treatment':
      return value;
  }
}

const { escapeHtml, unescapeAll } = new MarkdownIt().utils;

/** A restricted inline span, shared by the Markdown renderer and Studio. */
export function articleInfoMarkdown(kind: StoredArticleInfoKind, explanation: string, format?: MarkerNoteFormat) {
  const text = escapeHtml(explanation.replace(/\r\n?/g, '\n').trim()).replace(/\|/g, '&#124;').replace(/\n/g, '&#10;');
  const { symbol } = articleInfoMarkers[articleInfoKind(kind) ?? 'information'];
  return `<span data-article-info="${kind}" data-info-text="${text}"${format ? ' data-note-format="markdown"' : ''}>${symbol}</span>`;
}

export function parseArticleInfoOpening(source: string) {
  const match = /^<span data-article-info="([a-z-]+)" data-info-text="([^"<>\r\n]*)"( data-note-format="markdown")?>$/.exec(source);
  if (!match) return;
  const kind = articleInfoKind(match[1]);
  if (!kind) return;
  // Decode HTML entities only; backslashes in an explanation are literal.
  const explanation = match[2].replace(/&(?:#[xX][\da-fA-F]+|#\d+|[a-zA-Z][a-zA-Z\d]*);/g, entity => unescapeAll(entity)).trim();
  if (explanation) return { kind, explanation, ...(match[3] ? { format: 'markdown' as const } : {}) };
}

/** Recognize complete stored markers while scanning Markdown inline tokens. */
export function articleInfoAt(tokens: Token[], index: number) {
  const opening = tokens[index];
  if (opening.type !== 'html_inline') return;
  const info = parseArticleInfoOpening(opening.content);
  const symbol = tokens[index + 1];
  const closing = tokens[index + 2];
  if (info && symbol?.type === 'text' && symbol.content === articleInfoMarkers[info.kind].symbol
    && closing?.type === 'html_inline' && closing.content === '</span>') return info;
}
