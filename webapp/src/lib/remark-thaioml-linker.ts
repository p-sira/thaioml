import { remarkArticleData } from './remark-article-document';
import { visit, SKIP } from 'unist-util-visit';
import type { Plugin } from 'unified';
import type { Link, LinkReference, PhrasingContent, Root, RootContent } from 'mdast';
import { snomedLinkId, terminologyMatcher, type TerminologyIndex } from './terminology';

export function skipAutomaticTerminologyLinks(node: Root | RootContent) {
  return ['link', 'linkReference', 'heading', 'code', 'inlineCode', 'image', 'html'].includes(node.type)
    || Boolean(node.data && 'citationGenerated' in node.data);
}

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
    const matcher = terminologyMatcher(frontmatter.snomed_links, frontmatter.snomed_id ?? frontmatter.id);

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
    // Resolve terminology in the plain-text treatment order using exactly the
    // same mappings as the teaching text. Pass positions, not authored HTML.
    visit(tree, 'emphasis', current => {
      const properties = current.data?.hProperties;
      const details = properties?.['data-treatment-details'];
      if (typeof details !== 'string' || !matcher) return;
      const links = [...matcher(details)].map(({ start, phrase, id }) => ({
        start, length: phrase.length, href: destination(id),
      }));
      if (links.length) properties!['data-treatment-links'] = JSON.stringify(links);
    });
    visit(tree, (current, position, parent) => {
      if (skipAutomaticTerminologyLinks(current)) return SKIP;
      if (current.type !== 'text' || !parent || position === undefined || !matcher) return;
      const matches = [...matcher(current.value)];
      if (!matches.length) return;
      const children: PhrasingContent[] = [];
      let end = 0;
      for (const { phrase, start, id, label } of matches) {
        if (start > end) children.push({ type: 'text', value: current.value.slice(end, start) });
        const link: Link = { type: 'link', url: destination(id), children: [{ type: 'text', value: phrase }] };
        annotate(link, label || index[id]?.label);
        children.push(link);
        end = start + phrase.length;
      }
      if (end < current.value.length) children.push({ type: 'text', value: current.value.slice(end) });
      parent.children.splice(position, 1, ...children);
      return position + children.length;
    });
  };
};
