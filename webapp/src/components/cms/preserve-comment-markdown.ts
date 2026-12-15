import { diffChars } from 'diff';
import { articleCommentMark, stripArticleCommentMarks } from '@/lib/article-comment-markdown';

function commentRanges(markdown: string) {
  let removed = 0;
  return Array.from(markdown.matchAll(articleCommentMark), match => {
    const [, opening, id, text] = match;
    const from = match.index - removed;
    removed += match[0].length - text.length;
    return { from, to: from + text.length, opening, id };
  });
}

/** Apply annotation-only changes at their positions in the original Markdown. */
export function preserveCommentMarkdown(source: string, before: string, after: string) {
  if (source === before) return after;
  const serialized = stripArticleCommentMarks(before);
  if (serialized !== stripArticleCommentMarks(after)) return after;

  const previous = commentRanges(before);
  const current = commentRanges(after);
  const changed = new Set([...previous, ...current].flatMap(mark => {
    const same = (other: typeof mark) => other.from === mark.from && other.to === mark.to && other.opening === mark.opening;
    return previous.some(same) && current.some(same) ? [] : [mark.id];
  }));
  const original = stripArticleCommentMarks(source);
  const changes = diffChars(serialized, original, { maxEditLength: 2048 });
  if (!changes) return after;
  let editorOffset = 0;
  let sourceOffset = 0;
  const shared: { editorOffset: number; sourceOffset: number; end: number }[] = [];
  for (const { added, removed, value } of changes) {
    if (!added && !removed) shared.push({ editorOffset, sourceOffset, end: editorOffset + value.length });
    if (!added) editorOffset += value.length;
    if (!removed) sourceOffset += value.length;
  }

  const marks = commentRanges(source).filter(({ id }) => !changed.has(id));
  let segment = 0;
  for (const mark of current) {
    if (!changed.has(mark.id)) continue;
    const { from, to } = mark;
    while (segment < shared.length && shared[segment].end <= from) segment++;
    const match = shared[segment];
    if (!match || from < match.editorOffset || to > match.end) return after;
    const start = match.sourceOffset + from - match.editorOffset;
    const end = start + to - from;
    marks.push({ ...mark, from: start, to: end });
  }
  let result = '';
  let cursor = 0;
  for (const { from, to, opening } of marks.sort((a, b) => a.from - b.from)) {
    if (from < cursor) return after;
    result += original.slice(cursor, from) + opening + original.slice(from, to) + '</mark>';
    cursor = to;
  }
  return result + original.slice(cursor);
}
