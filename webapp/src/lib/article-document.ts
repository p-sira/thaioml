import { ArticleInputError } from './article-input-error';
import matter from 'gray-matter';
import { readArticleFrontmatter } from './article-frontmatter';
import MarkdownIt from 'markdown-it';

/** Reserved, terminal Markdown fences. Their payload is JSON, never teaching text. */
export const articleContainerKeys = {
  'thaioml-references': 'references',
  'thaioml-snomed-links': 'snomed_links',
} as const;
type Container = keyof typeof articleContainerKeys;
let parser: MarkdownIt | undefined;
const parseBlocks = (body: string) => (parser ??= new MarkdownIt({ html: true })).parse(body, {});
const containerMarker = /^ {0,3}(?:`{3,}|~{3,})[ \t]*thaioml-(?:references|snomed-links)[ \t]*\r?$/m;

export function isArticleContainer(value: string | null | undefined): value is Container {
  return typeof value === 'string' && Object.hasOwn(articleContainerKeys, value);
}

export function readArticleContainer(data: Record<string, unknown>, name: Container, payload: string) {
  const key = articleContainerKeys[name];
  if (Object.hasOwn(data, key)) throw new ArticleInputError(`Duplicate article field: ${key}.`);
  try {
    data[key] = JSON.parse(payload);
  } catch {
    throw new ArticleInputError(`Invalid JSON in ${name}.`);
  }
}

export function assertContainerFrontmatter(data: Record<string, unknown>) {
  for (const key of Object.values(articleContainerKeys)) {
    if (Object.hasOwn(data, key)) throw new ArticleInputError(`${key} must be stored in its article body container, not in frontmatter.`);
  }
}

/** Only root-level, closed, terminal fences count; ordinary code remains untouched. */
function parseDocument(source: string, historical: boolean) {
  const parsed = readArticleFrontmatter(source);
  const data = { ...parsed.data };
  const content = parsed.content;
  if (!historical) assertContainerFrontmatter(data);
  if (!containerMarker.test(content)) return { data, content };
  const tokens = parseBlocks(content);
  const lines = content.split(/(?<=\n)/);
  let firstLine: number | undefined;
  for (const token of tokens) {
    if (token.type === 'fence' && token.level === 0 && isArticleContainer(token.info.trim())) {
      const [start, end] = token.map!;
      const closing = lines[end - 1].trim();
      if (!closing.startsWith(token.markup) || !closing.split('').every(char => char === token.markup[0])) {
        throw new ArticleInputError(`Unclosed ${token.info} container.`);
      }
      firstLine ??= start;
      readArticleContainer(data, token.info.trim() as Container, token.content);
    } else if (firstLine !== undefined) {
      throw new ArticleInputError('Article containers must be at the end of the document.');
    }
  }
  return { data, content: firstLine === undefined ? content : lines.slice(0, firstLine).join('').replace(/(?:\r?\n)+$/, '\n') };
}

export type ArticleDocument = ReturnType<typeof parseArticleDocument>;

export function parseArticleDocument(source: string) {
  return parseDocument(source, false);
}

/** Only for immutable pre-migration Git blobs and the one-time migration. */
export function parseHistoricalArticleDocument(source: string) {
  return parseDocument(source, true);
}

/** Persist structured evidence after the editable Markdown body. */
export function stringifyArticleDocument(body: string, data: Record<string, unknown>) {
  if (containerMarker.test(body) && parseBlocks(body).some(token => token.type === 'fence' && token.level === 0 && isArticleContainer(token.info.trim()))) {
    throw new ArticleInputError('Reserved article containers cannot be added to teaching text.');
  }
  const frontmatter = { ...data };
  const containers: string[] = [];
  for (const [name, key] of Object.entries(articleContainerKeys)) {
    if (!Object.hasOwn(frontmatter, key)) continue;
    const value = frontmatter[key];
    delete frontmatter[key];
    if (value === undefined) continue;
    containers.push('```' + name + '\n' + JSON.stringify(value, null, 2) + '\n```');
  }
  const content = containers.length ? body.replace(/(?:\r?\n)+$/, '') + '\n\n' + containers.join('\n\n') + '\n' : body;
  // Store exactly one terminal newline, including articles without containers.
  return matter.stringify({ content }, frontmatter, { language: 'yaml' }).replace(/(?:\r?\n)+$/, '\n');
}
