import type { Emphasis, PhrasingContent, Root } from 'mdast';
import type { Plugin } from 'unified';
import { SKIP, visit } from 'unist-util-visit';
import { articleInfoMarkers, parseArticleInfoOpening } from './article-info';
import { markerNoteContent } from './marker-note';
import { parseTreatmentDetailsOpening } from './treatment-details';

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

type LinkRun = { mark?: Emphasis; children: PhrasingContent[] };

/** Split an authored link label at treatment occurrences, retaining its inline formatting. */
function linkRuns(children: PhrasingContent[]): LinkRun[] {
  const runs: LinkRun[] = [];
  const append = (run: LinkRun) => {
    const previous = runs.at(-1);
    if (previous && previous.mark === run.mark) previous.children.push(...run.children);
    else runs.push(run);
  };
  for (const child of children) {
    if (child.type === 'emphasis' && child.data?.hProperties?.['data-treatment-details']) {
      append({ mark: child, children: [...child.children] });
    } else if ('children' in child) {
      const nested = linkRuns(child.children as PhrasingContent[]);
      if (nested.some(run => run.mark)) {
        for (const run of nested) append({ mark: run.mark, children: [{ ...child, children: run.children } as PhrasingContent] });
      } else append({ children: [child] });
    } else append({ children: [child] });
  }
  return runs;
}

function markerNote(source: string, label: string): Emphasis {
  return {
    type: 'emphasis',
    data: { hName: 'span', hProperties: {
      className: ['article-marker-note'], 'data-marker-note-label': label,
    } },
    children: markerNoteContent(source, 'markdown'),
  };
}

/** Restore supported inline formatting without enabling raw HTML or MDX. */
export const remarkArticleMarks: Plugin<[], Root> = () => tree => {
  visit(tree, node => {
    if (!('children' in node) || !['paragraph', 'heading', 'tableCell', 'emphasis', 'strong', 'delete', 'link', 'linkReference'].includes(node.type)) return;
    const children = node.children as PhrasingContent[];
    const opened: { tag: string; index: number; properties: ReturnType<typeof markProperties>; treatment?: ReturnType<typeof parseTreatmentDetailsOpening> }[] = [];
    for (let i = 0; i < children.length; i++) {
      const child = children[i];
      if (child.type !== 'html') continue;
      const info = parseArticleInfoOpening(child.value);
      const marker = info && articleInfoMarkers[info.kind];
      const symbol = children[i + 1];
      const end = children[i + 2];
      if (info && marker && symbol?.type === 'text' && symbol.value === marker.symbol && end?.type === 'html' && end.value === '</span>' && ['paragraph', 'tableCell', 'strong', 'emphasis', 'delete'].includes(node.type)) {
        const button: PhrasingContent = {
          type: 'inlineCode',
          data: { hName: 'button', hProperties: {
            type: 'button', className: ['article-info-marker'], 'aria-label': marker.label,
            'data-article-info': info.kind, 'data-info-label': marker.label, 'data-info-text': info.explanation,
            ...(info.format && { 'data-note-format': info.format, 'aria-haspopup': 'dialog' }),
          } },
          value: marker.symbol,
        };
        children.splice(i, 3, info.format ? {
          type: 'emphasis',
          data: { hName: 'span', hProperties: { 'data-marker-note-owner': true } },
          children: [button, markerNote(info.explanation, marker.label)],
        } : button);
        continue;
      }
      const opening = /^<(mark|span)(\s[^]*?)?>$/i.exec(child.value);
      if (opening && !/\/\s*>$/.test(child.value)) {
        const tag = opening[1].toLowerCase();
        opened.push({ tag, index: i, properties: markProperties(tag, opening[2] ?? ''), treatment: parseTreatmentDetailsOpening(child.value) });
        continue;
      }
      const closing = /^<\/(mark|span)\s*>$/i.exec(child.value);
      if (!closing) continue;
      const start = opened.pop();
      if (!start || start.tag !== closing[1].toLowerCase()) {
        opened.length = 0;
        continue;
      }
      if (!start.properties && !start.treatment) continue;
      // Use a normal phrasing container so links, citations and other inline
      // Markdown keep their usual processing in both renderers.
      children.splice(start.index, i - start.index + 1, {
        type: 'emphasis',
        data: start.treatment ? {
          hName: 'span',
          hProperties: {
            className: ['article-treatment-details'],
            'data-treatment-details': start.treatment.details,
            'data-treatment-refs': start.treatment.referenceIds.join(' '),
          },
        } : { hName: start.tag, hProperties: start.properties },
        children: children.slice(start.index + 1, i),
      });
      i = start.index;
    }
  });
  // A link can contain several marked selections and ordinary label text.
  // Give each mark its own link and leave unmarked label runs as normal
  // anchors. The shared popup can then use the same occurrence-specific DOM
  // contract for authored links and links generated by the terminology pass.
  visit(tree, (node, index, parent) => {
    if ((node.type !== 'link' && node.type !== 'linkReference') || !parent || index === undefined) return;
    const runs = linkRuns(node.children);
    if (!runs.some(run => run.mark)) return;
    const replacement = runs.flatMap(({ mark, children }): PhrasingContent[] => {
      const link = { ...node, children };
      if (mark) return [{ ...mark, children: [link] }];
      // Whitespace between adjacent marks should not create an empty tab stop.
      return children.every(child => child.type === 'text' && !child.value.trim()) ? children : [link];
    });
    (parent.children as PhrasingContent[]).splice(index, 1, ...replacement);
    return [SKIP, index + replacement.length];
  });
  // Fumadocs collects structuredData from its stringifier. Attach details to
  // the containing search block once: inline Markdown handlers may stringify
  // the same emphasis or link repeatedly while escaping its delimiters.
  visit(tree, node => {
    if (node.type !== 'paragraph' && node.type !== 'heading' && node.type !== 'tableCell' && node.type !== 'blockquote') return;
    const contents: { heading: undefined; content: string }[] = [];
    visit(node, 'emphasis', mark => {
      const details = mark.data?.hProperties?.['data-treatment-details'];
      if (typeof details === 'string') contents.push({ heading: undefined, content: details });
    });
    if (contents.length) {
      node.data ??= {};
      node.data.structuredData = { contents: [...(node.data.structuredData?.contents ?? []), ...contents] };
    }
    return SKIP;
  });
};
