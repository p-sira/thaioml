export const articleCommentMark = /(<mark data-comment-id="(comment_[A-Za-z0-9_]+)"(?: data-resolved="true")?>)([^<\n]*)<\/mark>/g;

export function stripArticleCommentMarks(markdown: string) {
  return markdown.replace(articleCommentMark, '$3');
}

type CommentStatus = { id: string; status: 'open' | 'resolved' };

export function updateSavedCommentMarks(body: string, before: CommentStatus[], after: CommentStatus[]) {
  const previous = new Map(before.map(thread => [thread.id, thread.status]));
  const next = new Map(after.map(thread => [thread.id, thread.status]));
  return body.replace(articleCommentMark, (mark, _opening, id: string, text: string) => {
    const status = next.get(id);
    if (!previous.has(id) || previous.get(id) === status) return mark;
    if (!status) return text;
    return `<mark data-comment-id="${id}"${status === 'resolved' ? ' data-resolved="true"' : ''}>${text}</mark>`;
  });
}
