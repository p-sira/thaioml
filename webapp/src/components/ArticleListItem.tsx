import { Children, isValidElement, type ComponentPropsWithoutRef } from 'react';

/** Preserve the parent bullet and its links outside the native disclosure. */
export default function ArticleListItem({ children, className, ...props }: ComponentPropsWithoutRef<'li'>) {
  const content = Children.toArray(children);
  const nested = content.findIndex(child => isValidElement(child) && (child.type === 'ul' || child.type === 'ol'));
  if (nested === -1) return <li {...props} className={className}>{children}</li>;

  return (
    <li {...props} className={[className, 'article-disclosure'].filter(Boolean).join(' ')}>
      {content.slice(0, nested)}
      <details open>
        <summary aria-label="Toggle sub-items" />
        {content.slice(nested)}
      </details>
    </li>
  );
}
