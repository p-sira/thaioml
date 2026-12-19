import MarkdownIt from 'markdown-it';
import type { Emphasis, Link, PhrasingContent, Strong } from 'mdast';
import { installCitationRule } from './citation-markdown-rule';
import { snomedLinkId } from './terminology';

declare module 'mdast' {
  interface TextData {
    markerCitationIds?: string[];
  }
}

export type MarkerNoteFormat = 'markdown';

const markdown = new MarkdownIt({ html: false });
markdown.disable(['image', 'autolink', 'strikethrough']);
markdown.validateLink = url => Boolean(snomedLinkId(url));
installCitationRule(markdown);

export function markerNoteTokens(source: string) {
  return markdown.parseInline(source, {})[0].children ?? [];
}

export function markerNoteCitationGroups(source: string): string[][] {
  return markerNoteTokens(source).filter(token => token.type === 'thaioml_citation').map(token => token.meta);
}

export function markerNoteContent(source: string, format?: MarkerNoteFormat): PhrasingContent[] {
  if (!format) return [{ type: 'text', value: source }];
  const children: PhrasingContent[] = [];
  const stack = [children];
  for (const token of markerNoteTokens(source)) {
    const current = stack[stack.length - 1];
    if (token.nesting === -1) {
      stack.pop();
    } else if (token.type === 'em_open' || token.type === 'strong_open' || token.type === 'link_open') {
      const node: Emphasis | Strong | Link = token.type === 'link_open'
        ? { type: 'link', url: token.attrGet('href')!, children: [] }
        : { type: token.type === 'em_open' ? 'emphasis' : 'strong', children: [] };
      current.push(node);
      stack.push(node.children);
    } else if (token.type === 'code_inline') {
      current.push({ type: 'inlineCode', value: token.content });
    } else if (token.type === 'thaioml_citation') {
      current.push({ type: 'text', value: token.content, data: { markerCitationIds: token.meta } });
    } else {
      current.push({ type: 'text', value: token.type.endsWith('break') ? '\n' : token.content });
    }
  }
  return children;
}

/** Escape literal text before opting an existing plain note into formatting. */
export function escapeMarkerMarkdown(text: string) {
  return text.replace(/[\\`*_\[\]<>&]/g, '\\$&');
}
