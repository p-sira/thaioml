import type { Element, Root, RootContent } from 'hast';
import type { Plugin } from 'unified';
import { parseArticleImagePath } from './article-media';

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

function whitespace(node: RootContent) {
  return node.type === 'text' && !node.value.trim();
}

function figureImages(node: Element): Element[] | undefined {
  const images: Element[] = [];
  for (const child of node.children) {
    if (whitespace(child)) continue;
    if (child.type !== 'element' || child.tagName !== 'img' || typeof child.properties.src !== 'string' || !parseArticleImagePath(child.properties.src)) return;
    images.push(child);
  }
  if (images.length) return images;
}

/** Combine adjacent figure-only paragraphs for display, leaving text and list boundaries intact. */
function groupFigures(parent: Root | Element) {
  const children = parent.children;
  for (let i = 0; i < children.length; i++) {
    const node = children[i];
    if (node.type !== 'element') continue;
    const images = node.tagName === 'p' || node.tagName === 'li' ? figureImages(node) : undefined;
    if (!images) {
      groupFigures(node);
      continue;
    }
    if (node.tagName === 'p') {
      let end = i + 1;
      let cursor = end;
      while (cursor < children.length) {
        const next = children[cursor++];
        if (whitespace(next)) continue;
        const following = next.type === 'element' && next.tagName === 'p' ? figureImages(next) : undefined;
        if (!following) break;
        images.push(...following);
        end = cursor;
      }
      children.splice(i + 1, end - i - 1);
    }
    node.properties.className = [...(Array.isArray(node.properties.className) ? node.properties.className : []), 'article-media-row'];
    node.children = images;
  }
}

/** Group rendered article sections after heading IDs and the TOC are generated. */
export const rehypeArticleSections: Plugin<[{ preview?: boolean }?], Root> = ({ preview = false } = {}) => (tree, file) => {
  if (preview || /(?:^|[/\\])articles[/\\]/.test(file.path ?? '')) {
    tree.children = groupSections(tree.children);
    groupFigures(tree);
  }
};
