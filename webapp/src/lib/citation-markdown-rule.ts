import type MarkdownIt from 'markdown-it';
import type Token from 'markdown-it/lib/token';

const citationPattern = /^\[@([A-Za-z0-9][A-Za-z0-9_-]*)(?:\s*;\s*@[A-Za-z0-9][A-Za-z0-9_-]*)*\]/;
const installedParsers = new WeakSet<MarkdownIt>();

export function citationSyntax(ids: string[]): string {
  return `[${ids.map(id => `@${id}`).join('; ')}]`;
}

/** Install once per parser; normal Markdown rules handle escapes, code and links. */
export function installCitationRule(md: MarkdownIt) {
  if (installedParsers.has(md)) return;
  installedParsers.add(md);
  md.inline.ruler.after('link', 'thaioml_citation', (state, silent) => {
    // Link-label scanning must see balanced literal brackets, not a nested token.
    if (silent) return false;
    if ((state as typeof state & { linkLevel: number }).linkLevel > 0) return false;
    const match = citationPattern.exec(state.src.slice(state.pos));
    if (!match) return false;
    const token = state.push('thaioml_citation', '', 0);
    token.content = match[0];
    token.meta = [...new Set(match[0].slice(1, -1).split(';').map(key => key.trim().slice(1)))];
    state.pos += match[0].length;
    return true;
  });
  // Image alt text is plain text, so citation-shaped text stays literal there.
  md.core.ruler.after('inline', 'thaioml_citation_alt', state => {
    const walk = (tokens: Token[], inImage = false) => {
      for (const token of tokens) {
        if (inImage && token.type === 'thaioml_citation') token.type = 'text';
        if (token.children) walk(token.children, inImage || token.type === 'image');
      }
    };
    walk(state.tokens);
  });
}
