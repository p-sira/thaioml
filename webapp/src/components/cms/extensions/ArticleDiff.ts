import { Extension, createDocument, type Editor } from '@tiptap/core';
import { ChangeSet, simplifyChanges, type TokenEncoder } from '@tiptap/pm/changeset';
import type { Mark, Node } from '@tiptap/pm/model';
import { Plugin, PluginKey, Selection } from '@tiptap/pm/state';
import { StepMap } from '@tiptap/pm/transform';
import { Decoration, DecorationSet } from '@tiptap/pm/view';
import type { MarkdownStorage } from 'tiptap-markdown';
import { destroyDiffImageGroup, diffImageGroup, type DiffImage } from '../DiffImages';

const key = new PluginKey<DecorationSet | null>('articleDiff');

// Unlike the default encoder, include explicit links, formatting and node
// attributes (e.g. heading levels, citation IDs and table cell spans).
function tokenEncoder(): TokenEncoder<string> {
  const cache = new WeakMap<readonly Mark[], string>();
  function marksKey(marks: readonly Mark[]) {
    let value = cache.get(marks);
    if (value === undefined) {
      value = JSON.stringify(marks.map(mark => mark.toJSON()));
      cache.set(marks, value);
    }
    return value;
  }
  return {
    encodeCharacter: (char, marks) => `text:${char}:${marksKey(marks)}`,
    encodeNodeStart: node => `start:${node.type.name}:${JSON.stringify(node.attrs)}:${marksKey(node.marks)}`,
    encodeNodeEnd: node => `end:${node.type.name}`,
    compareTokens: (a, b) => a === b,
  };
}

type Block = { node: Node; pos: number; end: number; signature: string };
function blocks(doc: Node): Block[] {
  const result: Block[] = [];
  doc.forEach((node, pos) => result.push({ node, pos, end: pos + node.nodeSize, signature: JSON.stringify(node.toJSON()) }));
  return result;
}

// Anchor the diff on unchanged blocks. The change-set library limits the
// size of a single diff, so comparing entire long articles would otherwise
// highlight unchanged sections when there are distant edits.
function anchors(before: Block[], after: Block[]) {
  const unique = (items: Block[]) => {
    const indices = new Map<string, number>();
    items.forEach(({ signature }, i) => indices.set(signature, indices.has(signature) ? -1 : i));
    return indices;
  };
  const oldIndices = unique(before);
  const newIndices = unique(after);
  const pairs = before.flatMap((block, i) => {
    const j = newIndices.get(block.signature);
    return oldIndices.get(block.signature) === i && j !== undefined && j >= 0 ? [{ i, j }] : [];
  });
  // Longest increasing subsequence of matching block positions.
  const tails: number[] = [];
  const previous: number[] = [];
  pairs.forEach(({ j }, index) => {
    let lo = 0, hi = tails.length;
    while (lo < hi) {
      const mid = (lo + hi) >>> 1;
      if (pairs[tails[mid]].j < j) lo = mid + 1;
      else hi = mid;
    }
    previous[index] = lo ? tails[lo - 1] : -1;
    tails[lo] = index;
  });
  const result: { before: Block; after: Block }[] = [];
  for (let index = tails[tails.length - 1]; index !== undefined && index >= 0; index = previous[index]) {
    const { i, j } = pairs[index];
    result.push({ before: before[i], after: after[j] });
  }
  return result.reverse();
}

export function articleChanges(before: Node, after: Node) {
  if (before.eq(after)) return [];
  const changes: { fromA: number; toA: number; fromB: number; toB: number }[] = [];
  const encoder = tokenEncoder();
  let oldPos = 0, newPos = 0;
  function compare(oldEnd: number, newEnd: number) {
    const oldPart = before.copy(before.content.cut(oldPos, oldEnd));
    const newPart = after.copy(after.content.cut(newPos, newEnd));
    const start = oldPart.content.findDiffStart(newPart.content);
    if (start === null) return;
    const end = oldPart.content.findDiffEnd(newPart.content)!;
    // The matching prefix and suffix may overlap when text is repeated.
    const suffix = Math.min(
      oldPart.content.size - Math.max(start, end.a),
      newPart.content.size - Math.max(start, end.b),
    );
    const map = new StepMap([start, oldPart.content.size - start - suffix, newPart.content.size - start - suffix]);
    const diff = ChangeSet.create(oldPart, () => true, encoder).addSteps(newPart, [map], true);
    for (const change of simplifyChanges(diff.changes, newPart)) {
      changes.push({
        fromA: oldPos + change.fromA, toA: oldPos + change.toA,
        fromB: newPos + change.fromB, toB: newPos + change.toB,
      });
    }
  }
  const oldBlocks = blocks(before), newBlocks = blocks(after);
  let oldIndex = 0, newIndex = 0;
  function compareGap(oldEnd: number, newEnd: number) {
    // Pair corresponding edited blocks at the start of a gap when they
    // share content. This keeps a deleted paragraph's punctuation from
    // matching the end of an adjacent edited paragraph.
    while (oldIndex < oldBlocks.length && newIndex < newBlocks.length) {
      const a = oldBlocks[oldIndex], b = newBlocks[newIndex];
      if (a.pos >= oldEnd || b.pos >= newEnd || a.node.type !== b.node.type) break;
      const sharedPrefix = a.node.content.findDiffStart(b.node.content);
      if (sharedPrefix === 0) break;
      compare(a.end, b.end);
      oldPos = a.end;
      newPos = b.end;
      oldIndex++;
      newIndex++;
    }
    compare(oldEnd, newEnd);
    while (oldIndex < oldBlocks.length && oldBlocks[oldIndex].pos < oldEnd) oldIndex++;
    while (newIndex < newBlocks.length && newBlocks[newIndex].pos < newEnd) newIndex++;
  }
  for (const anchor of anchors(oldBlocks, newBlocks)) {
    compareGap(anchor.before.pos, anchor.after.pos);
    oldPos = anchor.before.end;
    newPos = anchor.after.end;
    oldIndex++;
    newIndex++;
  }
  compareGap(before.content.size, after.content.size);
  return changes;
}

function leafText(node: Node): string {
  switch (node.type.name) {
    case 'image': return '';
    case 'citation': return `[@${node.attrs.ids.join('; @')}]`;
    case 'hardBreak': return '\n';
    case 'horizontalRule': return '[Horizontal rule]';
    default: return `[${node.type.name}]`;
  }
}

function removedContent(doc: Node, from: number, to: number) {
  const text = nonImageText(doc, from, to);
  const details = new Set<string>();
  doc.nodesBetween(from, to, (node, pos) => {
    if (node.type.name === 'image') return false;
    if (!node.isText && (pos >= from || pos + node.nodeSize <= to)) {
      const attrs = Object.entries(node.attrs).filter(([, value]) => value != null);
      details.add(node.type.name + (attrs.length ? ': ' + JSON.stringify(Object.fromEntries(attrs)) : ''));
    }
    for (const mark of node.marks) {
      const attrs = Object.entries(mark.attrs).filter(([, value]) => value != null);
      details.add(mark.type.name + (attrs.length ? ': ' + JSON.stringify(Object.fromEntries(attrs)) : ''));
    }
  });
  return {
    text: text || (details.size ? `[${[...details].join(', ')}]` : '[Block boundary]'),
    title: ['Removed from comparison revision', ...details].join('\n'),
  };
}

function nonImageText(doc: Node, from: number, to: number) {
  return doc.textBetween(from, to, '\n', leafText);
}

function imagesBetween(doc: Node, from: number, to: number) {
  const images: DiffImage[] = [];
  if (from < to) doc.nodesBetween(from, to, (node, pos) => {
    if (node.type.name === 'image') images.push({ node, pos });
  });
  return images;
}

function inlinePosition(doc: Node, pos: number) {
  const resolved = doc.resolve(pos);
  return resolved.parent.inlineContent ? pos
    : (Selection.findFrom(resolved, 1, true) ?? Selection.findFrom(resolved, -1, true))?.from ?? pos;
}

type ImageRevisions = { baseline?: string; target?: string; historicalTarget?: boolean };

function decorations(before: Node, after: Node, revisions: ImageRevisions) {
  const changes = articleChanges(before, after);
  const items: Decoration[] = [];
  const rendered = new Set<number>();
  function imageWidget(pos: number, sides: Parameters<typeof diffImageGroup>[0]) {
    items.push(Decoration.widget(pos, () => diffImageGroup(sides), { side: -1, marks: [], stopEvent: () => true, ignoreSelection: true, destroy: destroyDiffImageGroup }));
  }
  function replaceImages(images: DiffImage[]) {
    for (const { node, pos } of images) {
      rendered.add(pos);
      items.push(Decoration.node(pos, pos + node.nodeSize, { class: 'article-diff-image-hidden' }));
    }
  }
  for (const { fromA, toA, fromB, toB } of changes) {
    const oldImages = imagesBetween(before, fromA, toA);
    const newImages = imagesBetween(after, fromB, toB);
    const oldText = fromA < toA && nonImageText(before, fromA, toA).trim();
    const newText = fromB < toB && nonImageText(after, fromB, toB).trim();
    const paired = oldImages.length > 0 && newImages.length > 0 && ((!oldText && !newText) || (oldImages.length === 1 && newImages.length === 1));
    if (paired) {
      imageWidget(newImages[0].pos, [
        { images: oldImages, revision: revisions.baseline, historical: true, label: 'Original', kind: 'removed' },
        { images: newImages, revision: revisions.target, historical: revisions.historicalTarget, label: 'Revised', kind: 'added' },
      ]);
      replaceImages(newImages);
    } else {
      if (oldImages.length) imageWidget(inlinePosition(after, fromB), [
        { images: oldImages, revision: revisions.baseline, historical: true, label: 'Removed', kind: 'removed' },
      ]);
      for (const image of newImages) imageWidget(image.pos, [
        { images: [image], revision: revisions.target, historical: revisions.historicalTarget, label: 'Added', kind: 'added' },
      ]);
      replaceImages(newImages);
    }
    if (fromA < toA && (!oldImages.length || oldText)) {
      const removed = removedContent(before, fromA, toA);
      const { parent } = after.resolve(fromB);
      const tableRole = parent.type.spec.tableRole;
      // Keep deleted blocks between their neighbors. Table and row boundaries
      // require rows or cells, so keep their removed text in a nearby textblock.
      const block = !parent.inlineContent && tableRole !== 'table' && tableRole !== 'row';
      const pos = block ? fromB : inlinePosition(after, fromB);
      items.push(Decoration.widget(pos, () => {
        const element = document.createElement('del');
        element.className = 'article-diff-removed theme-highlight-rose theme-text-red';
        element.textContent = removed.text;
        element.title = removed.title;
        if (!block) return element;
        const list = parent.type.name === 'bulletList' || parent.type.name === 'orderedList';
        const wrapper = document.createElement(list ? 'li' : 'p');
        wrapper.append(element);
        return wrapper;
      }, { side: -1, marks: [] }));
    }
    if (fromB < toB) {
      after.nodesBetween(fromB, toB, (node, pos) => {
        if (node.type.name === 'image') return false;
        const attrs = { class: 'article-diff-added theme-highlight-emerald', title: 'Added or changed since comparison revision' };
        if (node.isText) {
          items.push(Decoration.inline(Math.max(fromB, pos), Math.min(toB, pos + node.nodeSize), attrs));
        } else if (node.isLeaf || (pos >= fromB && pos < toB) || (pos + node.nodeSize > fromB && pos + node.nodeSize <= toB)) {
          items.push(Decoration.node(pos, pos + node.nodeSize, attrs));
          return false;
        }
      });
    }
  }
  // Even unchanged images in a historical target must use that snapshot's
  // media, since it may no longer be present at the current branch head.
  if (revisions.historicalTarget) {
    for (const image of imagesBetween(after, 0, after.content.size)) {
      if (rendered.has(image.pos)) continue;
      imageWidget(image.pos, [{ images: [image], revision: revisions.target, historical: true }]);
      replaceImages([image]);
    }
  }
  return { count: changes.length, decorations: DecorationSet.create(after, items) };
}

export const ArticleDiff = Extension.create({
  name: 'articleDiff',
  addProseMirrorPlugins() {
    return [new Plugin<DecorationSet | null>({
      key,
      state: {
        init: () => null,
        apply(transaction, previous) {
          const next = transaction.getMeta(key) as { decorations: DecorationSet | null } | undefined;
          return next ? next.decorations : previous;
        },
      },
      // Read-only comparison also blocks document-changing commands, including undo.
      filterTransaction: (transaction, state) => !transaction.docChanged || key.getState(state) == null,
      props: { decorations: state => key.getState(state) ?? null },
    })];
  },
});

export function showArticleDiff(editor: Editor, baselineBody: string, revisions: ImageRevisions = {}) {
  const storage = editor.storage as unknown as { markdown: MarkdownStorage & { parser: { parse(content: string): string } } };
  const before = createDocument(storage.markdown.parser.parse(baselineBody), editor.schema);
  const result = decorations(before, editor.state.doc, revisions);
  editor.view.dispatch(editor.state.tr.setMeta(key, { decorations: result.decorations }).setMeta('addToHistory', false));
  return result.count;
}

export function lockArticleDiff(editor: Editor) {
  editor.view.dispatch(editor.state.tr.setMeta(key, { decorations: DecorationSet.empty }).setMeta('addToHistory', false));
}

export function clearArticleDiff(editor: Editor) {
  editor.view.dispatch(editor.state.tr.setMeta(key, { decorations: null }).setMeta('addToHistory', false));
}
