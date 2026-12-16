import type { Editor } from '@tiptap/core';
import type { Node as ProseMirrorNode } from '@tiptap/pm/model';
import { diffChars } from 'diff';

// The stored source can differ from the editor's serialization (for example,
// comments, list markers, and whitespace). Align the two without rewriting it.
function mapOffset(from: string, to: string, offset: number) {
  if (from === to) return offset;
  const changes = diffChars(from, to, { maxEditLength: 2048, timeout: 50 });
  if (!changes) return Math.round(offset / Math.max(1, from.length) * to.length);
  let source = 0;
  let target = 0;
  for (const change of changes) {
    const length = change.value.length;
    if (change.added) target += length;
    else {
      if (offset < source + length) return target + (change.removed ? 0 : offset - source);
      source += length;
      if (!change.removed) target += length;
    }
  }
  return to.length;
}

function renderedBlocks(editor: Editor) {
  const doc = editor.state.doc;
  const { serializer } = (editor.storage as unknown as { markdown: { serializer: { serialize(node: ProseMirrorNode): string } } }).markdown;
  const blocks: { element: HTMLElement; from: number; to: number }[] = [];
  let markdown = '';
  doc.forEach((node, position) => {
    const element = editor.view.nodeDOM(position);
    const text = serializer.serialize(doc.type.create(null, node));
    if (!text) return;
    if (markdown) markdown += '\n\n';
    const from = markdown.length;
    markdown += text;
    if (element instanceof HTMLElement) blocks.push({ element, from, to: markdown.length });
  });
  return { markdown, blocks };
}

const clamp = (value: number) => Math.max(0, Math.min(1, value));
const normalize = (source: string) => source.replace(/\r\n?/g, '\n');

export function scrollWithinPane(
  pane: HTMLElement,
  target: { top: number; bottom: number },
  block: 'center' | 'nearest',
  behavior: ScrollBehavior,
) {
  const paneTop = pane.getBoundingClientRect().top + pane.clientTop;
  const top = target.top - paneTop;
  const bottom = target.bottom - paneTop - pane.clientHeight;
  let offset = (top + bottom) / 2;
  if (block === 'nearest') {
    const above = top < 0;
    const below = bottom > 0;
    if (above === below) return;
    offset = Math.abs(top) < Math.abs(bottom) ? top : bottom;
  }
  if (offset) pane.scrollTo({ top: pane.scrollTop + offset, behavior });
}

export function markdownScrollOffset(editor: Editor, scroller: HTMLElement, source: string) {
  if (!scroller.scrollTop) return 0;
  const { markdown, blocks } = renderedBlocks(editor);
  const top = scroller.getBoundingClientRect().top + scroller.clientTop;
  for (const { element, from, to } of blocks) {
    const rect = element.getBoundingClientRect();
    if (rect.bottom <= top) continue;
    const fraction = clamp((top - rect.top) / Math.max(1, rect.height));
    return mapOffset(markdown, normalize(source), Math.round(from + fraction * (to - from)));
  }
  return normalize(source).length;
}

export function restoreRichScroll(editor: Editor, scroller: HTMLElement, source: string, offset: number) {
  if (!offset) {
    scroller.scrollTop = 0;
    return;
  }
  const { markdown, blocks } = renderedBlocks(editor);
  const position = mapOffset(normalize(source), markdown, offset);
  const block = blocks.find(({ to }) => position < to) ?? blocks.at(-1);
  if (!block) return;
  const rect = block.element.getBoundingClientRect();
  const fraction = clamp((position - block.from) / Math.max(1, block.to - block.from));
  scroller.scrollTop += rect.top + fraction * rect.height - scroller.getBoundingClientRect().top - scroller.clientTop;
}
