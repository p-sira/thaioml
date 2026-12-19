import { Mark, createDocument, type Editor, type Range } from '@tiptap/core';
import type { MarkType, ResolvedPos, Node as ProseMirrorNode } from '@tiptap/pm/model';
import { Plugin } from '@tiptap/pm/state';
import { Decoration, DecorationSet } from '@tiptap/pm/view';
import type { MarkdownMarkSpec, MarkdownStorage } from 'tiptap-markdown';
import { normalizeTreatmentDetails, treatmentDetailsMarkdownOpening, type TreatmentDetails } from '@/lib/treatment-details';
import { markerNoteCitationGroups } from '@/lib/marker-note';
import { treatmentDetailsOccurrences } from '@/lib/citations';

const markdown: MarkdownMarkSpec = {
  serialize: {
    open: (_state, mark) => treatmentDetailsMarkdownOpening(mark.attrs as TreatmentDetails),
    close: '</span>',
  },
  parse: {},
};

export const TreatmentDetailsMark = Mark.create({
  name: 'treatmentDetails',
  // Keep the annotation outside bold, italic and link marks in both serializers.
  priority: 1100,
  inclusive: false,
  addAttributes() {
    return {
      details: { default: '', rendered: false, parseHTML: () => null },
      referenceIds: { default: [], rendered: false, parseHTML: () => null },
    };
  },
  parseHTML() {
    return [{ tag: 'span[data-treatment-details][data-treatment-refs]', getAttrs: element => {
      if (typeof element === 'string') return false;
      try {
        return normalizeTreatmentDetails({
          details: element.getAttribute('data-treatment-details') ?? '',
          referenceIds: (element.getAttribute('data-treatment-refs') ?? '').split(' '),
        });
      } catch { return false; }
    } }];
  },
  renderHTML({ mark }) {
    const value = normalizeTreatmentDetails(mark.attrs as TreatmentDetails);
    return ['span', {
      'data-treatment-details': value.details,
      'data-treatment-refs': value.referenceIds.join(' '),
      class: 'article-treatment-details',
    }, 0];
  },
  addStorage() { return { markdown }; },
  addProseMirrorPlugins() {
    const decorate = (doc: ProseMirrorNode) => DecorationSet.create(doc,
      treatmentDetailsSnapshot(doc).map(({ to, text }) => Decoration.widget(to, () => {
        const button = document.createElement('button');
        button.type = 'button';
        button.className = 'article-treatment-marker';
        button.setAttribute('aria-label', `Treatment details: ${text}`);
        button.setAttribute('aria-haspopup', 'dialog');
        return button;
      }, { side: -1, marks: [], stopEvent: () => true, ignoreSelection: true })));
    return [new Plugin<DecorationSet>({
      state: {
        init: (_, state) => decorate(state.doc),
        apply: (transaction, previous) => transaction.docChanged ? decorate(transaction.doc) : previous,
      },
      props: { decorations(state) { return this.getState(state); } },
    })];
  },
});

export type TreatmentDetailsTarget = {
  doc: ProseMirrorNode;
  range: Range;
  value: TreatmentDetails;
  existing: boolean;
};

function treatmentRangeAt($pos: ResolvedPos, type: MarkType) {
  const parent = $pos.parent;
  let child = parent.childAfter($pos.parentOffset);
  let mark = child.node?.marks.find(mark => mark.type === type);
  if (!mark) {
    child = parent.childBefore($pos.parentOffset);
    mark = child.node?.marks.find(mark => mark.type === type);
  }
  if (!mark || !child.node) return null;
  let from = $pos.start() + child.offset;
  let to = from + child.node.nodeSize;
  // Mark.eq compares array-valued reference IDs by value, not by identity.
  for (let i = child.index - 1; i >= 0 && mark.isInSet(parent.child(i).marks); i--) from -= parent.child(i).nodeSize;
  for (let i = child.index + 1; i < parent.childCount && mark.isInSet(parent.child(i).marks); i++) to += parent.child(i).nodeSize;
  return { range: { from, to }, value: normalizeTreatmentDetails(mark.attrs as TreatmentDetails) };
}

/** The occurrence is the contiguous run of equal marks within one text block. */
export function treatmentDetailsTarget(editor: Editor, range: Range): TreatmentDetailsTarget | null {
  const { doc, schema } = editor.state;
  const type = schema.marks.treatmentDetails;
  if (!type) return null;
  const { from, to } = range;
  const $from = doc.resolve(from), $to = doc.resolve(to);
  if (!$from.sameParent($to) || !$from.parent.isTextblock || !$from.parent.type.allowsMarkType(type)) return null;
  const existing = treatmentRangeAt($from, type);
  if (existing && from >= existing.range.from && to <= existing.range.to) return { doc, ...existing, existing: true };
  if (from === to || !doc.textBetween(from, to).trim()) return null;
  let supported = true;
  doc.nodesBetween(from, to, node => {
    if (node.isInline && (!node.isText || node.marks.some(mark => mark.type === type || mark.type.excludes(type)))) supported = false;
  });
  return supported ? { doc, range, value: { details: '', referenceIds: [] }, existing: false } : null;
}

/** Preserve position, wording and evidence independently of other Markdown marks. */
export function treatmentDetailsSnapshot(doc: ProseMirrorNode) {
  const result: { from: number; to: number; text: string; value: TreatmentDetails }[] = [];
  doc.descendants((node, pos) => {
    const mark = node.marks.find(mark => mark.type.name === 'treatmentDetails');
    if (!node.isText || !mark) return;
    const value = normalizeTreatmentDetails(mark.attrs as TreatmentDetails);
    const previous = result.at(-1);
    if (previous && previous.to === pos && JSON.stringify(previous.value) === JSON.stringify(value)) {
      previous.to += node.nodeSize;
      previous.text += node.text;
    } else result.push({ from: pos, to: pos + node.nodeSize, text: node.text ?? '', value });
  });
  return result;
}

export function editorEvidenceGroups(doc: ProseMirrorNode, replacement?: Range & { position: number; groups: string[][] }): string[][] {
  const groups = replacement?.groups.map(ids => ({ from: replacement.position, ids })) ?? [];
  const add = (from: number, ids: string[]) => {
    if (!replacement || from < replacement.from || from >= replacement.to) groups.push({ from, ids });
  };
  for (const { from, value } of treatmentDetailsSnapshot(doc)) add(from, value.referenceIds);
  doc.descendants((node, from) => {
    if (node.type.name === 'citation') add(from, node.attrs.ids);
    if (node.type.name === 'articleInfo' && node.attrs.format === 'markdown') {
      for (const ids of markerNoteCitationGroups(node.attrs.explanation)) add(from, ids);
    }
  });
  return groups.sort((a, b) => a.from - b.from).map(({ ids }) => ids);
}

function markdownStorage(editor: Editor) {
  return (editor.storage as unknown as { markdown: MarkdownStorage & {
    parser: { parse(content: string): string };
    serializer: { serialize(doc: ProseMirrorNode): string };
  } }).markdown;
}

function sameTreatmentOccurrences(source: ReturnType<typeof treatmentDetailsOccurrences>, snapshot: ReturnType<typeof treatmentDetailsSnapshot>) {
  return JSON.stringify(source) === JSON.stringify(snapshot.map(({ text, value }) => ({ text, value })));
}

/** Validate source before replacing the working document. Other legacy citation
 * errors can still be repaired in Studio; only treatment marks are checked here. */
export function validateTreatmentDetailsSource(editor: Editor, body: string, references: unknown, parsedDoc?: ProseMirrorNode) {
  if (!/data-treatment-/i.test(body)) return;
  const occurrences = treatmentDetailsOccurrences(body);
  if (!occurrences.length) return;
  const ids = new Set(Array.isArray(references) ? references.map(reference => reference?.id) : []);
  const missing = [...new Set(occurrences.flatMap(({ value }) => value.referenceIds))].filter(id => !ids.has(id));
  if (missing.length) throw new Error(missing.map(id => `Missing reference: ${id}.`).join('\n'));
  const storage = markdownStorage(editor);
  const doc = parsedDoc ?? createDocument(storage.parser.parse(body), editor.schema);
  const snapshot = treatmentDetailsSnapshot(doc);
  if (!sameTreatmentOccurrences(occurrences, snapshot)) {
    throw new Error('Treatment details cannot be opened without changing their selected text or references.');
  }
  const serialized = storage.serializer.serialize(doc);
  if (!sameTreatmentOccurrences(treatmentDetailsOccurrences(serialized), snapshot)) {
    throw new Error('Treatment details cannot be opened without changing their selected text or references.');
  }
  const reparsed = createDocument(storage.parser.parse(serialized), editor.schema);
  if (JSON.stringify(snapshot) !== JSON.stringify(treatmentDetailsSnapshot(reparsed))) {
    throw new Error('Treatment details cannot be opened without changing their selected text or references.');
  }
}

export function validateTreatmentDetailsRoundTrip(editor: Editor, body: string) {
  const current = treatmentDetailsSnapshot(editor.state.doc);
  const occurrences = treatmentDetailsOccurrences(body);
  if (!sameTreatmentOccurrences(occurrences, current)) {
    throw new Error('Treatment details cannot be saved without changing their selected text or references.');
  }
  if (!occurrences.length) return;
  const parsed = createDocument(markdownStorage(editor).parser.parse(body), editor.schema);
  if (JSON.stringify(current) !== JSON.stringify(treatmentDetailsSnapshot(parsed))) {
    throw new Error('Treatment details cannot be saved without changing their selected text or references.');
  }
}
