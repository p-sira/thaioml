'use client';

import { useEffect, useRef, type ReactNode } from 'react';
import { delegate, type Instance, type Props } from 'tippy.js';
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
    const options: Partial<Props> = {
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
        title.textContent = reference.getAttribute('data-info-label') ?? reference.getAttribute('data-reference-label') ?? reference.getAttribute('data-terminology-label') ?? reference.getAttribute('data-article-title') ?? '';
        const abstract = document.createElement('p');
        abstract.className = 'article-preview-abstract';
        abstract.textContent = reference.getAttribute('data-info-text') ?? reference.getAttribute('data-reference-preview') ?? reference.getAttribute('data-article-abstract') ?? '';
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
    };
    const previews = delegate(container.current, {
      ...options, target: 'a[data-article-abstract], a[data-reference-preview], a[data-terminology-label]',
    });
    const information = delegate(container.current, {
      ...options, target: 'button[data-article-info][data-info-text]',
      trigger: 'mouseenter focus click', touch: true, delay: [150, 100],
    });
    const dismiss = (event: KeyboardEvent) => {
      if (event.key === 'Escape') active?.hide();
    };
    const reveal = (hash: string) => {
      if (!hash) return;
      let id: string;
      try { id = decodeURIComponent(hash.slice(1)); } catch { return; }
      const target = document.getElementById(id);
      if (!target || !container.current?.contains(target)) return;
      let opened = false;
      const open = (details: HTMLDetailsElement) => {
        if (!details.open) {
          details.open = true;
          opened = true;
        }
      };
      const section = target.matches('h2,h3,h4,h5,h6') && target.parentElement?.matches('.article-section')
        ? target.parentElement.querySelector<HTMLDetailsElement>(':scope > details') : null;
      if (section) open(section);
      for (let parent = target.parentElement; parent && parent !== container.current; parent = parent.parentElement) {
        if (parent instanceof HTMLDetailsElement && parent.parentElement?.matches('.article-disclosure')) open(parent);
      }
      return opened ? target : undefined;
    };
    const revealHash = () => reveal(window.location.hash)?.scrollIntoView();
    const revealLink = (event: MouseEvent) => {
      if (event.defaultPrevented || event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
      const link = event.target instanceof Element ? event.target.closest('a[href]') : null;
      if (!(link instanceof HTMLAnchorElement) || link.target && link.target !== '_self' || link.download) return;
      if (link.origin === location.origin && link.pathname === location.pathname && link.search === location.search) reveal(link.hash);
    };
    const closedDetails = new Set<HTMLDetailsElement>();
    const beforePrint = () => {
      active?.hide();
      container.current?.querySelectorAll<HTMLDetailsElement>('.article-disclosure > details:not([open])').forEach(details => {
        closedDetails.add(details);
        details.open = true;
      });
    };
    const afterPrint = () => {
      closedDetails.forEach(details => { details.open = false; });
      closedDetails.clear();
    };
    document.addEventListener('keydown', dismiss);
    document.addEventListener('click', revealLink);
    window.addEventListener('hashchange', revealHash);
    revealHash();
    window.addEventListener('beforeprint', beforePrint);
    window.addEventListener('afterprint', afterPrint);
    return () => {
      document.removeEventListener('keydown', dismiss);
      document.removeEventListener('click', revealLink);
      window.removeEventListener('hashchange', revealHash);
      window.removeEventListener('beforeprint', beforePrint);
      window.removeEventListener('afterprint', afterPrint);
      previews.destroy();
      information.destroy();
    };
  }, []);
  return <article ref={container} className={className}>{children}</article>;
}
