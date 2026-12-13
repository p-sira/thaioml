import matter from 'gray-matter';
import { ArticleInputError } from './article-input-error';

/** Article metadata is YAML data, never a language-selected executable parser. */
export function readArticleFrontmatter(source: string) {
  const text = source.replace(/^\uFEFF/, '');
  if (/^---(?!-)/.test(text) && !/^---[ \t]*\r?\n/.test(text)) {
    throw new ArticleInputError('Article frontmatter must use plain YAML delimiters.');
  }
  const parsed = matter(text, { language: 'yaml' });
  if (!parsed.data || typeof parsed.data !== 'object' || Array.isArray(parsed.data)) {
    throw new ArticleInputError('Article frontmatter must be a YAML mapping.');
  }
  return parsed;
}
