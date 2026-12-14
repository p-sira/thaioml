import type { Root } from 'mdast';
import type { Plugin } from 'unified';
import { remarkArticleData } from './remark-article-document';

/** The page supplies the title from metadata; tolerate the old redundant H1. */
export const remarkArticleTitle: Plugin<[{ preview?: boolean }?], Root> = ({ preview = false } = {}) => (tree, file) => {
  if (!preview && !/(?:^|[/\\])articles[/\\]/.test(file.path ?? '')) return;
  const { title } = remarkArticleData(tree, file);
  const first = tree.children[0];
  if (typeof title === 'string' && first?.type === 'heading' && first.depth === 1
    && first.children.length === 1 && first.children[0].type === 'text' && first.children[0].value === title) {
    tree.children.shift();
  }
};
