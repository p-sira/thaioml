/** Remove the redundant, plain leading title used by older articles. */
export function stripArticleTitle(body: string, title: unknown): string {
  if (typeof title !== 'string' || !title || /[\r\n]/.test(title)) return body;
  const match = /^((?:\r?\n)*)# ([^\r\n]+)(?:\r?\n(?:\r?\n|$)|$)/.exec(body);
  return match && match[2] === title ? match[1] + body.slice(match[0].length) : body;
}
