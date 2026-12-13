import type { TOCItemType } from 'fumadocs-core/toc';
import { Children, isValidElement, type ReactNode } from 'react';

// Fumadocs titles may include inline Markdown links. Keep the contents link
// itself as the only interactive element.
function headingText(node: ReactNode): string {
  return Children.toArray(node).map(child => {
    if (typeof child === 'string' || typeof child === 'number') return String(child);
    if (isValidElement<{ children?: ReactNode }>(child)) return headingText(child.props.children);
    return '';
  }).join('');
}

export default function ArticleContents({ items, mobile = false }: { items: TOCItemType[]; mobile?: boolean }) {
  if (!items.length) return null;
  const links = <nav aria-label="Article contents">
    <ul className="space-y-2 text-sm">
      {items.map(item => <li key={item.url} style={{ paddingInlineStart: `${Math.max(0, item.depth - 2) * 0.75}rem` }}>
        <a href={item.url} className="block wrap-anywhere text-foreground-muted hover:text-accent hover:underline">{headingText(item.title)}</a>
      </li>)}
    </ul>
  </nav>;
  if (mobile) return <details className="article-ui not-prose mb-5 rounded-md border border-border px-3 py-2 xl:hidden">
    <summary className="cursor-pointer text-sm font-medium text-foreground">Contents</summary>
    <div className="pt-3">{links}</div>
  </details>;
  return <aside className="article-ui hidden xl:block min-w-0">
    <div className="sticky top-6 max-h-[calc(100dvh-3rem)] overflow-y-auto border-l border-border pl-5 pb-2">
      <p className="mb-3 text-sm font-semibold text-foreground">On this page</p>
      {links}
    </div>
  </aside>;
}
