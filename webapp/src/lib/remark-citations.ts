import { remarkArticleData } from './remark-article-document';
import type { Plugin } from 'unified';
import type { Root, Text, PhrasingContent, RootContent, Paragraph, Link } from 'mdast';
import type { Parent } from 'unist';
import { citationMarkdown, citationErrors, markerReferenceGroups, treatmentDetailsOccurrences, numberReferences, sortCitationIds, type ArticleReference } from './citations';

function backlinkLabel(index: number) {
  let label = '';
  for (let number = index + 1; number > 0; number = Math.floor((number - 1) / 26)) {
    label = String.fromCharCode(97 + (number - 1) % 26) + label;
  }
  return label;
}

/** Produce ordinary static HTML through the MDX AST; reference text is never HTML. */
export const remarkCitations: Plugin<[], Root> = () => (tree, file) => {
  const source = String(file.value);
  const data = remarkArticleData(tree, file);
  const groups: string[][] = [];
  const occurrences = new Map<string, string[]>();
  let occurrence = 0;
  let markerNumber = 0;
  const pending: { node: Parent; ids: string[]; anchors: (string | undefined)[] }[] = [];
  const treatments: { properties: Record<string, unknown>; ids: string[] }[] = [];

  function recordOccurrence(id: string, anchor: string) {
    const existing = occurrences.get(id) ?? [];
    if (!existing.includes(anchor)) occurrences.set(id, [...existing, anchor]);
  }

  function citation(ids: string[], markerAnchor?: string) {
    groups.push(ids);
    const anchors = ids.map(id => {
      const anchor = markerAnchor ?? `citation-${++occurrence}`;
      recordOccurrence(id, anchor);
      return markerAnchor ? undefined : anchor;
    });
    const sup = { type: 'mdxJsxTextElement', name: 'sup', attributes: [], data: { citationGenerated: true }, children: [] };
    pending.push({ node: sup, ids, anchors });
    return sup;
  }

  function transform(parent: Parent, insideLink = false, markerAnchor?: string) {
    if (['code', 'inlineCode'].includes(parent.type)) return;
    const properties = (parent.data as { hProperties?: Record<string, unknown> } | undefined)?.hProperties;
    if (properties?.['data-marker-note-owner']) {
      markerAnchor = `marker-note-${++markerNumber}`;
      properties.id = markerAnchor;
    }
    const treatmentRefs = properties?.['data-treatment-refs'];
    if (properties && typeof treatmentRefs === 'string') {
      const ids = treatmentRefs.split(' ');
      const anchor = `treatment-${treatments.length + 1}`;
      properties.id = anchor;
      groups.push(ids);
      for (const id of ids) recordOccurrence(id, anchor);
      treatments.push({ properties, ids });
    }
    // Link labels cannot contain inline citations, but may contain treatment marks.
    if (insideLink || ['link', 'linkReference'].includes(parent.type)) {
      for (const child of parent.children) if ('children' in child) transform(child as Parent, true, markerAnchor);
      return;
    }
    parent.children = parent.children.flatMap(node => {
      if (node.type !== 'text') {
        if ('children' in node) transform(node as Parent, false, markerAnchor);
        return [node];
      }
      const text = node as Text;
      if (text.data?.markerCitationIds) return [citation(text.data.markerCitationIds, markerAnchor)];
      if (!text.position) return [node];
      const raw = source.slice(text.position.start.offset, text.position.end.offset);
      const tokens = citationMarkdown.parseInline(raw, {})[0]?.children ?? [];
      if (!tokens.some(token => token.type === 'thaioml_citation')) return [node];
      if (tokens.some(token => !['text', 'softbreak', 'thaioml_citation'].includes(token.type))) return [node];
      if (tokens.map(token => token.type === 'softbreak' ? '\n' : token.content).join('') !== text.value) return [node];
      return tokens.map(token => {
        if (token.type !== 'thaioml_citation') return { type: 'text', value: token.type === 'softbreak' ? '\n' : token.content } as Text;
        return citation(token.meta);
      });
    });
  }
  transform(tree);
  // A malformed raw mark must never disappear silently at publication.
  if (/data-treatment-/i.test(source)) {
    const expected = treatmentDetailsOccurrences(source).map(({ value }) => value);
    const rendered = treatments.map(({ properties, ids }) => ({ details: properties['data-treatment-details'], referenceIds: ids }));
    if (JSON.stringify(expected) !== JSON.stringify(rendered)) file.fail('Treatment details markup cannot be rendered without losing evidence.');
  }
  if (source.includes('data-note-format="markdown"')) {
    const rendered = pending.filter(({ anchors }) => anchors[0] === undefined).map(({ ids }) => ids);
    if (JSON.stringify(markerReferenceGroups(source)) !== JSON.stringify(rendered)) {
      file.fail('Marker notes cannot be rendered without losing citations.');
    }
  }
  const errors = citationErrors(data.references, groups);
  if (errors.length) file.fail(errors.join('\n'));
  const references = (data.references ?? []) as ArticleReference[];
  if (!references.length) return;
  const numbers = numberReferences(references, groups);
  for (const { properties, ids } of treatments) {
    const sortedIds = sortCitationIds(ids, numbers);
    properties['data-treatment-refs'] = sortedIds.join(' ');
    properties['data-treatment-reference-numbers'] = sortedIds.map(id => numbers.get(id)).join(' ');
  }
  const referenceById = new Map(references.map(reference => [reference.id, reference]));
  for (const { node, ids, anchors } of pending) {
    const anchorById = new Map(ids.map((id, index) => [id, anchors[index]]));
    node.children = [
      { type: 'text', value: '[' } as Text,
      ...sortCitationIds(ids, numbers).flatMap((id, index) => {
        const link: Link = {
          type: 'link', url: `#reference-${id}`,
          data: { hProperties: {
            id: anchorById.get(id), 'aria-label': `Reference ${numbers.get(id)}`,
            'data-reference-label': `Reference ${numbers.get(id)}`,
            'data-reference-preview': referenceById.get(id)!.text,
          } },
          children: [{ type: 'text', value: String(numbers.get(id)) }],
        };
        return index ? [{ type: 'text', value: ', ' } as Text, link] : [link];
      }),
      { type: 'text', value: ']' } as Text,
    ];
  }
  const sorted = [...references].sort((a, b) => numbers.get(a.id)! - numbers.get(b.id)!);
  tree.children.push(
    { type: 'heading', depth: 2, data: { hProperties: { id: 'article-references' } }, children: [{ type: 'text', value: 'References' }] },
    { type: 'list', ordered: true, start: 1, spread: false, data: { citationGenerated: true, hProperties: { className: ['article-reference-list'] } }, children: sorted.map(reference => {
      const anchors = occurrences.get(reference.id) ?? [];
      const number = numbers.get(reference.id);
      const children: PhrasingContent[] = [];
      const backlinks = anchors.map((anchor, index): Link => ({
        type: 'link', url: `#${anchor}`,
        data: { hProperties: { 'aria-label': `Back to citation ${index + 1} of reference ${number}` } },
        children: [{ type: 'text', value: anchors.length === 1 ? '^' : backlinkLabel(index) }],
      }));
      if (backlinks.length === 1) children.push(backlinks[0]);
      if (backlinks.length > 1) {
        children.push({ type: 'text', value: '^ ' }, {
          type: 'mdxJsxTextElement', name: 'sup', attributes: [],
          children: backlinks.flatMap((link, index): PhrasingContent[] => index ? [{ type: 'text', value: ' ' }, link] : [link]),
        });
      }
      if (backlinks.length) children.push({ type: 'text', value: ' ' });
      children.push({ type: 'text', value: reference.text });
      if (reference.url) children.push({ type: 'text', value: ' ' }, {
        type: 'link', url: reference.url,
        data: { hProperties: { className: ['article-reference-source'], 'aria-label': `Source for reference ${number}` } },
        children: [],
      });
      return { type: 'listItem', spread: false, data: { hProperties: { id: `reference-${reference.id}` } }, children: [{ type: 'paragraph', children } as Paragraph] };
    }) } as RootContent,
  );
};
