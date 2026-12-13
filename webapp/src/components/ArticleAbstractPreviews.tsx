'use client';

import { useEffect, useRef, type ReactNode } from 'react';
import { delegate, type Instance } from 'tippy.js';
import 'tippy.js/dist/tippy.css';

/**
 * One delegated listener for the entire article. Only anchors annotated by
 * the server can display a preview. Abstracts and citations are plain text.
 */
export default function ArticleAbstractPreviews({ children, className }: {
  children: ReactNode;
  className?: string;
}) {
  const container = useRef<HTMLElement>(null);
  useEffect(() => {
    if (!container.current) return;
    let active: Instance | undefined;
    const previews = delegate(container.current, {
      target: 'a[data-article-abstract], a[data-reference-preview], a[data-terminology-label]',
      theme: 'article-abstract',
      trigger: 'mouseenter focus',
      touch: false,
      delay: [300, 100],
      duration: [0, 0],
      interactive: true,
      interactiveBorder: 8,
      appendTo: () => document.body,
      placement: 'top',
      maxWidth: 360,
      aria: { content: 'describedby', expanded: false },
      ignoreAttributes: true,
      content(reference) {
        const content = document.createElement('div');
        const title = document.createElement('strong');
        title.className = 'article-preview-title';
        title.textContent = reference.getAttribute('data-reference-label') ?? reference.getAttribute('data-terminology-label') ?? reference.getAttribute('data-article-title') ?? '';
        const abstract = document.createElement('p');
        abstract.className = 'article-preview-abstract';
        abstract.textContent = reference.getAttribute('data-reference-preview') ?? reference.getAttribute('data-article-abstract') ?? '';
        content.append(title);
        if (abstract.textContent) content.append(abstract);
        return content;
      },
      onShow(instance) {
        if (active !== instance) active?.hide();
        active = instance;
      },
      onHidden(instance) {
        if (active === instance) active = undefined;
      },
    });
    const dismiss = (event: KeyboardEvent) => {
      if (event.key === 'Escape') active?.hide();
    };
    const closedDetails = new Set<HTMLDetailsElement>();
    const beforePrint = () => {
      active?.hide();
      container.current?.querySelectorAll<HTMLDetailsElement>('li.article-disclosure > details:not([open])').forEach(details => {
        closedDetails.add(details);
        details.open = true;
      });
    };
    const afterPrint = () => {
      closedDetails.forEach(details => { details.open = false; });
      closedDetails.clear();
    };
    document.addEventListener('keydown', dismiss);
    window.addEventListener('beforeprint', beforePrint);
    window.addEventListener('afterprint', afterPrint);
    return () => {
      document.removeEventListener('keydown', dismiss);
      window.removeEventListener('beforeprint', beforePrint);
      window.removeEventListener('afterprint', afterPrint);
      previews.destroy();
    };
  }, []);
  return <article ref={container} className={className}>{children}</article>;
}
