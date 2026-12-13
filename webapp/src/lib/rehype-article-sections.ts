import type { Element, Root, RootContent } from 'hast';
import type { Plugin } from 'unified';

function headingLevel(node: RootContent): number {
  return node.type === 'element' && /^h[1-6]$/.test(node.tagName) ? Number(node.tagName[1]) : 0;
}

function headingText(node: Element): string {
  return node.children.map(child => child.type === 'text' ? child.value : child.type === 'element' ? headingText(child) : '').join('');
}

function groupSections(nodes: RootContent[]): RootContent[] {
  const result: RootContent[] = [];
  for (let i = 0; i < nodes.length; i++) {
    const heading = nodes[i];
    const level = headingLevel(heading);
    if (level < 2 || heading.type !== 'element') {
      result.push(heading);
      continue;
    }
    let end = i + 1;
    while (end < nodes.length) {
      const next = nodes[end];
      const depth = headingLevel(next);
      if (depth && depth <= level || String(next.type) === 'mdxjsEsm' || next.type === 'element' && next.properties.dataFootnotes !== undefined) break;
      end++;
    }
    const content = nodes.slice(i + 1, end);
    if (!content.some(node => node.type !== 'text' || node.value.trim())) {
      result.push(heading, ...content);
    } else {
      const summary: Element = {
        type: 'element', tagName: 'summary',
        properties: { ariaLabel: `Toggle ${headingText(heading).trim() || 'section'}` }, children: [],
      };
      result.push({
        type: 'element', tagName: 'section', properties: { className: ['article-disclosure', 'article-section'] },
        children: [heading, {
          type: 'element', tagName: 'details', properties: { open: true },
          children: [summary, ...groupSections(content)] as Element['children'],
        }],
      });
    }
    i = end - 1;
  }
  return result;
}

/** Group rendered article sections after heading IDs and the TOC are generated. */
export const rehypeArticleSections: Plugin<[{ preview?: boolean }?], Root> = ({ preview = false } = {}) => (tree, file) => {
  if (preview || /(?:^|[/\\])articles[/\\]/.test(file.path ?? '')) {
    tree.children = groupSections(tree.children);
  }
};
