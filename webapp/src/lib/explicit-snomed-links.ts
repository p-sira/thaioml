import MarkdownIt from 'markdown-it';
import type Token from 'markdown-it/lib/token';
import { articleInfoAt } from './article-info';
import { markerNoteTokens } from './marker-note';
import { snomedLinkId } from './terminology';

const parser = new MarkdownIt({ html: true });

/** Distinct authored SNOMED links, in document order, including reference links. */
export function explicitSnomedLinks(markdown: string): { id: string; label: string }[] {
  const links: { id: string; label: string }[] = [];
  const seen = new Set<string>();
  function collect(tokens: Token[], allowMarkers: boolean) {
    for (let i = 0; i < tokens.length; i++) {
      const token = tokens[i];
      const marker = allowMarkers ? articleInfoAt(tokens, i) : undefined;
      if (marker?.format) collect(markerNoteTokens(marker.explanation), false);
      if (token.type !== 'link_open') continue;
      const id = snomedLinkId(token.attrGet('href') ?? '');
      if (!id) continue;
      let label = '';
      for (let j = i + 1; j < tokens.length && tokens[j].type !== 'link_close'; j++) {
        if (['text', 'code_inline', 'image'].includes(tokens[j].type)) label += tokens[j].content;
        else if (['softbreak', 'hardbreak'].includes(tokens[j].type)) label += ' ';
      }
      label = label.trim();
      const key = JSON.stringify([id, label]);
      if (seen.has(key)) continue;
      seen.add(key);
      links.push({ id, label });
    }
  }
  for (const block of parser.parse(markdown, {})) collect(block.children ?? [], true);
  return links;
}
