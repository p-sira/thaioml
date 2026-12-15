export const articleCommentMark = /(<mark data-comment-id="(comment_[A-Za-z0-9_]+)"(?: data-resolved="true")?>)([^<\n]*)<\/mark>/g;

export function stripArticleCommentMarks(markdown: string) {
  return markdown.replace(articleCommentMark, '$3');
}
