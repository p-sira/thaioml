import { isMap, isNode, isScalar, parseDocument, stringify } from 'yaml';
import { readArticleFrontmatter } from './article-frontmatter';
import { ArticleInputError } from './article-input-error';

/** Patch the YAML field and teaching body in place, preserving the original containers. */
export function writeArticleComments(source: string, previousBody: string, body: string, comments: unknown[]) {
  const { matter, content } = readArticleFrontmatter(source);
  const frontmatter = source.slice(0, source.length - content.length);
  const start = frontmatter.indexOf(matter, frontmatter.startsWith('\uFEFF') ? 4 : 3);
  const yaml = parseDocument(matter);
  const map = yaml.contents;
  if (start < 0 || yaml.errors.length || !isMap(map) || !map.range) {
    throw new ArticleInputError('Studio could not locate the article frontmatter.');
  }
  const lineEnding = frontmatter.includes('\r\n') ? '\r\n' : '\n';
  const field = map.items.find(({ key }) => isScalar(key) && key.value === 'comments');
  let nextYaml: string;
  if (map.flow) {
    const value = JSON.stringify(comments);
    const range = isNode(field?.value) ? field.value.range : undefined;
    const end = map.range[1] - 1;
    const prefix = matter.slice(0, end);
    if (field && !range) throw new ArticleInputError('Studio could not locate the article comments.');
    nextYaml = range
      ? matter.slice(0, range[0]) + value + matter.slice(range[1])
      : prefix + (map.items.length && !/,\s*$/.test(prefix) ? ', ' : '') + `comments: ${value}` + matter.slice(end);
  } else {
    const key = field?.key ?? map.items[0]?.key;
    const keyStart = isScalar(key) ? key.range?.[0] : undefined;
    const indent = keyStart === undefined ? '' : ' '.repeat(keyStart - matter.lastIndexOf('\n', keyStart - 1) - 1);
    const block = stringify({ comments }, { schema: 'yaml-1.1' }).trimEnd().replaceAll('\n', lineEnding + indent);
    if (field && keyStart !== undefined) {
      const range = isNode(field.value) ? field.value.range : undefined;
      if (!range) throw new ArticleInputError('Studio could not locate the article comments.');
      const end = range[2];
      nextYaml = matter.slice(0, keyStart) + block + (matter[end - 1] === '\n' ? lineEnding : '') + matter.slice(end);
    } else {
      const end = matter.endsWith('\r') ? matter.length - 1 : matter.length;
      nextYaml = matter.slice(0, end) + lineEnding + indent + block + matter.slice(end);
    }
  }
  const withoutFinalNewlines = (text: string) => text.replace(/(?:\r?\n)+$/, '');
  const teachingText = withoutFinalNewlines(previousBody);
  if (!content.startsWith(teachingText)) throw new ArticleInputError('Studio could not locate the article body.');
  return frontmatter.slice(0, start) + nextYaml + frontmatter.slice(start + matter.length)
    + withoutFinalNewlines(body) + content.slice(teachingText.length);
}
