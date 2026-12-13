import { readArticleFrontmatter } from './article-frontmatter';
import type { Root } from 'mdast';
import type { VFile } from 'vfile';
import { assertContainerFrontmatter, isArticleContainer, readArticleContainer } from './article-document';

/** Extract reserved blocks once, before generating citations or links. */
export function remarkArticleData(tree: Root, file: VFile): Record<string, unknown> {
  if (file.data.thaiomlArticleData) return file.data.thaiomlArticleData as Record<string, unknown>;
  const data = { ...((file.data.frontmatter ?? readArticleFrontmatter(String(file.value)).data) as Record<string, unknown>) };
  assertContainerFrontmatter(data);
  let seenContainer = false;
  tree.children = tree.children.filter(node => {
    if (node.type === 'code' && isArticleContainer(node.lang) && !node.meta) {
      seenContainer = true;
      // Unclosed fences are also represented as code nodes by Markdown parsers.
      const raw = String(file.value).slice(node.position?.start.offset, node.position?.end.offset);
      const opening = /^ {0,3}(`{3,}|~{3,})/.exec(raw)?.[1];
      const closing = raw.trimEnd().split('\n').at(-1)?.trim() ?? '';
      if (!opening || !closing.startsWith(opening) || !closing.split('').every(char => char === opening[0])) {
        throw new Error(`Unclosed ${node.lang} container.`);
      }
      readArticleContainer(data, node.lang, node.value);
      return false;
    }
    if (seenContainer) throw new Error('Article containers must be at the end of the document.');
    return true;
  });
  file.data.thaiomlArticleData = data;
  return data;
}
