import { stripArticleTitle } from './article-title';
import { citationMarkdown } from './citations';

const words = new Intl.Segmenter('en', { granularity: 'word' });
const url = /\b(?:https?:\/\/|www\.)[^\s<>]+/gi;

export function articleBodyWordCount(body: string, title: unknown) {
  let count = 0;
  for (const token of citationMarkdown.parse(stripArticleTitle(body, title), {})) {
    if (token.type !== 'inline') continue;
    const text = token.children?.map(child => {
      if (child.type === 'text' || child.type === 'code_inline') return child.content;
      if (['softbreak', 'hardbreak', 'image', 'thaioml_citation'].includes(child.type)) return ' ';
      return '';
    }).join('').replace(url, ' ') ?? '';
    for (const segment of words.segment(text)) {
      if (segment.isWordLike) count++;
    }
  }
  return count;
}
