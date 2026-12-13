import { remarkArticleData } from './remark-article-document';
import { visit, SKIP } from 'unist-util-visit';
import type { Plugin } from 'unified';
import type { Link, LinkReference, PhrasingContent, Root } from 'mdast';
import { conceptId, snomedLinkId, terminologyLinks, type TerminologyIndex } from './terminology';

export const remarkThaiOMLLinker: Plugin<[TerminologyIndex, string?], Root> = (index, manifestPath) => {
  const destination = (id: string) => index[id]?.article ?? `/stub/${id}`;
  function annotate(link: Link | LinkReference, label: string | undefined) {
    if (!label) return;
    let visible = '';
    visit(link, 'text', node => { visible += node.value; });
    if (!visible.trim() || visible.trim().toLowerCase() === label.toLowerCase()) return;
    link.data = { ...link.data, hProperties: { ...link.data?.hProperties, 'data-terminology-label': label } };
  }
  return (tree, file) => {
    // Destinations may change while this article's Markdown stays unchanged.
    const compiler = file.data._compiler as { addDependency?: (path: string) => void } | undefined;
    if (manifestPath) compiler?.addDependency?.(manifestPath);
    const frontmatter = remarkArticleData(tree, file);
    const ownId = conceptId(String(frontmatter.snomed_id ?? frontmatter.id ?? ''));
    const links = terminologyLinks(frontmatter.snomed_links);
    const terms = Object.keys(links).filter(term => conceptId(links[term].split('|')[0]) !== ownId).sort((a, b) => b.length - a.length);
    const escapeRegExp = (text: string) => text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    // Unicode boundaries also support Thai and phrases ending in punctuation.
    const pattern = terms.length ? new RegExp(`(?<![\\p{L}\\p{N}_])(${terms.map(escapeRegExp).join('|')})(?![\\p{L}\\p{N}_])`, 'gu') : undefined;

    // Resolve authored links even inside headings; exclusions below apply to auto-linking.
    const definitionLabels = new Map<string, string>();
    visit(tree, current => {
      if (current.type !== 'link' && current.type !== 'definition') return;
      const id = snomedLinkId(current.url);
      if (id) {
        current.url = destination(id);
        const label = index[id]?.label;
        if (current.type === 'link') annotate(current, label);
        else if (label && !definitionLabels.has(current.identifier)) definitionLabels.set(current.identifier, label);
      }
      else if (/^snomed:/i.test(current.url)) throw new Error(`Invalid SNOMED link: ${current.url}.`);
    });
    visit(tree, 'linkReference', current => annotate(current, definitionLabels.get(current.identifier)));
    visit(tree, (current, position, parent) => {
      if (['link', 'linkReference', 'heading', 'code', 'inlineCode', 'image', 'html'].includes(current.type) || current.data && 'citationGenerated' in current.data) return SKIP;
      if (current.type !== 'text' || !parent || position === undefined || !pattern) return;
      const matches = [...current.value.matchAll(pattern)];
      if (!matches.length) return;
      const children: PhrasingContent[] = [];
      let end = 0;
      for (const match of matches) {
        const start = match.index!;
        if (start > end) children.push({ type: 'text', value: current.value.slice(end, start) });
        const [rawId, ...labelParts] = links[match[0]].split('|');
        const id = conceptId(rawId)!;
        const link: Link = { type: 'link', url: destination(id), children: [{ type: 'text', value: match[0] }] };
        annotate(link, labelParts.join('|').trim() || index[id]?.label);
        children.push(link);
        end = start + match[0].length;
      }
      if (end < current.value.length) children.push({ type: 'text', value: current.value.slice(end) });
      parent.children.splice(position, 1, ...children);
      return position + children.length;
    });
  };
};
