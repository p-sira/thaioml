import type { PhrasingContent, Root } from 'mdast';
import type { Plugin } from 'unified';
import { visit } from 'unist-util-visit';
import { articleInfoLabels, parseArticleInfoOpening } from './article-info';

const highlightColors = new Set(['amber', 'emerald', 'sky', 'purple', 'rose', 'accent']);
const textColors = new Set(['muted', 'accent', 'blue', 'green', 'amber', 'red', 'purple']);

function markProperties(tag: string, source: string) {
  // Accept only the attributes used by the editor. Reconstruct the classes
  // from the palette instead of forwarding HTML attributes from the draft.
  const attributes = new Map<string, string>();
  const attributePattern = /\s+([\w-]+)(?:\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'=<>`]+)))?/gy;
  while (source.slice(attributePattern.lastIndex).trim()) {
    const match = attributePattern.exec(source);
    if (!match) return;
    const name = match[1].toLowerCase();
    if (!['class', 'data-highlight', 'data-color', 'data-text-color'].includes(name) || attributes.has(name)) return;
    attributes.set(name, match[2] ?? match[3] ?? match[4] ?? '');
  }
  if (tag === 'mark') {
    const color = attributes.get('data-highlight') ?? attributes.get('data-color') ?? 'amber';
    if (highlightColors.has(color) && !attributes.has('data-text-color')) {
      return { 'data-highlight': color, className: ['theme-highlight', `theme-highlight-${color}`] };
    }
  } else {
    const color = attributes.get('data-text-color');
    if (color && textColors.has(color) && !attributes.has('data-highlight')) {
      return { 'data-text-color': color, className: ['theme-text', `theme-text-${color}`] };
    }
  }
}

/** Restore supported inline formatting without enabling raw HTML or MDX. */
export const remarkArticleMarks: Plugin<[], Root> = () => tree => {
  visit(tree, node => {
    if (!('children' in node) || !['paragraph', 'heading', 'tableCell', 'emphasis', 'strong', 'delete', 'link', 'linkReference'].includes(node.type)) return;
    const children = node.children as PhrasingContent[];
    const opened: { tag: string; index: number; properties: ReturnType<typeof markProperties> }[] = [];
    for (let i = 0; i < children.length; i++) {
      const child = children[i];
      if (child.type !== 'html') continue;
      const info = parseArticleInfoOpening(child.value);
      const label = children[i + 1];
      const end = children[i + 2];
      if (info && label?.type === 'text' && label.value === 'i' && end?.type === 'html' && end.value === '</span>' && ['paragraph', 'tableCell'].includes(node.type)) {
        children.splice(i, 3, {
          type: 'inlineCode',
          data: { hName: 'button', hProperties: {
            type: 'button', className: ['article-info-marker'], 'aria-label': articleInfoLabels[info.kind],
            'data-article-info': info.kind, 'data-info-label': articleInfoLabels[info.kind], 'data-info-text': info.explanation,
          } },
          value: 'i',
        });
        continue;
      }
      const opening = /^<(mark|span)(\s[^]*?)?>$/i.exec(child.value);
      if (opening && !/\/\s*>$/.test(child.value)) {
        const tag = opening[1].toLowerCase();
        opened.push({ tag, index: i, properties: markProperties(tag, opening[2] ?? '') });
        continue;
      }
      const closing = /^<\/(mark|span)\s*>$/i.exec(child.value);
      if (!closing) continue;
      const start = opened.pop();
      if (!start || start.tag !== closing[1].toLowerCase()) {
        opened.length = 0;
        continue;
      }
      if (!start.properties) continue;
      // Use a normal phrasing container so links, citations and other inline
      // Markdown keep their usual processing in both renderers.
      children.splice(start.index, i - start.index + 1, {
        type: 'emphasis',
        data: { hName: start.tag, hProperties: start.properties },
        children: children.slice(start.index + 1, i),
      });
      i = start.index;
    }
  });
};
