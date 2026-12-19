'use client';

import { useEffect, useRef, type ReactNode } from 'react';
import { delegate, type Instance, type Props, type ReferenceElement } from 'tippy.js';
import 'tippy.js/dist/tippy.css';

const treatmentMark = '[data-treatment-details][data-treatment-refs]';
const infoMark = 'button[data-article-info][data-info-text]';
const richInfoMark = `${infoMark}[data-note-format="markdown"]`;
const interactiveMarker = `${treatmentMark}, ${richInfoMark}`;

function markerNote(source: Element | null, className: string) {
  if (!source?.matches('.article-marker-note')) return;
  const note = document.createElement('p');
  note.className = className + ' whitespace-pre-wrap';
  note.append(...Array.from(source.childNodes, child => child.cloneNode(true)));
  return note;
}

function treatmentLinks(reference: Element) {
  return [...reference.querySelectorAll<HTMLAnchorElement>('a[href]:not([data-reference-preview])')];
}

function navigationLink(href: string, value: string, target?: string) {
  const link = document.createElement('a');
  link.href = href;
  if (!['http:', 'https:', 'mailto:', 'tel:'].includes(link.protocol)) return;
  link.textContent = value;
  if (target) link.target = target;
  link.rel = 'noopener noreferrer';
  return link;
}

function treatmentOrder(reference: Element, originals: HTMLAnchorElement[]) {
  const details = reference.getAttribute('data-treatment-details') ?? '';
  const order = document.createElement('p');
  order.className = 'article-preview-treatment';
  const runs: { start: number; length: number; link: HTMLAnchorElement }[] = [];
  const add = (start: number, length: number, href: string, target?: string) => {
    if (!Number.isInteger(start) || !Number.isInteger(length) || start < 0 || length <= 0 ||
        start + length > details.length || runs.some(run => start < run.start + run.length && run.start < start + length)) return;
    const link = navigationLink(href, details.slice(start, start + length), target);
    if (link) runs.push({ start, length, link });
  };
  try {
    const mapped = JSON.parse(reference.getAttribute('data-treatment-links') ?? '[]');
    if (Array.isArray(mapped)) for (const run of mapped) {
      if (run && typeof run.href === 'string') add(run.start, run.length, run.href);
    }
  } catch { /* Unavailable metadata leaves the authored order readable. */ }
  // An occurrence can also have an explicit Markdown link with no auto-link
  // mapping. Its visible wording is a safe, local fallback.
  for (const original of originals) {
    const phrase = original.textContent?.trim();
    if (!phrase) continue;
    const escaped = phrase.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const pattern = new RegExp(`(?<![\\p{L}\\p{N}_])${escaped}(?![\\p{L}\\p{N}_])`, 'giu');
    for (const match of details.matchAll(pattern)) add(match.index, match[0].length, original.href, original.target);
  }
  let end = 0;
  for (const { start, length, link } of runs.sort((a, b) => a.start - b.start)) {
    order.append(details.slice(end, start), link);
    end = start + length;
  }
  order.append(details.slice(end));
  return order;
}

function treatmentContent(reference: Element, container: HTMLElement) {
  const content = document.createElement('div');
  const heading = (value: string | HTMLAnchorElement) => {
    const title = document.createElement('strong');
    title.className = 'article-preview-title';
    title.append(value);
    content.append(title);
  };
  const paragraph = (value: string, className: string) => {
    const p = document.createElement('p');
    p.className = className;
    p.textContent = value;
    content.append(p);
  };
  const originals = treatmentLinks(reference);
  heading('Treatment details');
  const order = treatmentOrder(reference, originals);
  content.append(order);
  const linkedDestinations = new Set([...order.querySelectorAll('a')].map(link => link.href));
  const shownConcepts = new Set<string>();
  for (const original of originals) {
    if (shownConcepts.has(original.href)) continue;
    shownConcepts.add(original.href);
    const title = original.getAttribute('data-terminology-label') ?? original.getAttribute('data-article-title') ?? original.textContent ?? '';
    const abstract = original.getAttribute('data-article-abstract');
    if (title && (abstract || !linkedDestinations.has(original.href))) {
      heading(linkedDestinations.has(original.href) ? title : navigationLink(original.href, title, original.target) ?? title);
    }
    if (abstract) paragraph(abstract, 'article-preview-abstract');
  }
  const actions = document.createElement('div');
  actions.className = 'article-preview-actions';
  const ids = reference.getAttribute('data-treatment-refs')?.split(' ') ?? [];
  const numbers = reference.getAttribute('data-treatment-reference-numbers')?.split(' ') ?? [];
  ids.forEach((id, index) => {
    if (!/^[A-Za-z0-9][A-Za-z0-9_-]*$/.test(id)) return;
    const target = document.getElementById(`reference-${id}`);
    if (!target || !container.contains(target)) return;
    const number = numbers[index] || (target.parentElement?.tagName === 'OL' ? String([...target.parentElement.children].indexOf(target) + 1) : id);
    const link = document.createElement('a');
    link.href = `#reference-${id}`;
    link.textContent = `Reference ${number}`;
    actions.append(link);
  });
  if (actions.childElementCount) content.append(actions);
  return content;
}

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
    const article = container.current;
    let active: Instance | undefined;
    let pinnedMarker: Instance | undefined;
    let focusRequested: Element | undefined;
    let markerOrigin: HTMLElement | undefined;
    const focusMarker = (instance: Instance) => {
      focusRequested = undefined;
      const dialog = instance.popper.querySelector<HTMLElement>('[role="dialog"]');
      if (dialog) dialog.tabIndex = -1;
      const link = dialog?.querySelector<HTMLElement>('a[href]');
      (link ?? dialog)?.focus();
    };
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
        const explanation = reference.getAttribute('data-info-text');
        if (explanation !== null) abstract.classList.add('whitespace-pre-wrap');
        abstract.textContent = explanation ?? reference.getAttribute('data-reference-preview') ?? reference.getAttribute('data-article-abstract') ?? '';
        content.append(title);
        const formatted = explanation !== null && markerNote(reference.nextElementSibling, 'article-preview-abstract');
        if (formatted) content.append(formatted);
        else if (abstract.textContent) content.append(abstract);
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
      ...options, target: `:is(a[data-article-abstract], a[data-reference-preview], a[data-terminology-label]):not(${treatmentMark} a)`,
    });
    const information = delegate(container.current, {
      ...options, target: `${infoMark}:not([data-note-format])`,
      trigger: 'mouseenter focus click', touch: true, delay: [150, 100],
    });
    const markerOptions: Partial<Props> = {
      ...options,
      touch: true, delay: [150, 100],
      role: 'dialog', aria: { content: null, expanded: false },
      onShown(instance) {
        if (focusRequested === instance.reference) focusMarker(instance);
      },
      onHidden(instance) {
        options.onHidden?.(instance);
        if (pinnedMarker === instance) pinnedMarker = undefined;
        if (focusRequested === instance.reference) focusRequested = undefined;
      },
    };
    const formattedInformation = delegate(article, {
      ...markerOptions, target: richInfoMark, trigger: 'mouseenter focus click',
      onShow(instance) {
        options.onShow?.(instance);
        instance.popper.querySelector('[role="dialog"]')?.setAttribute('aria-label',
          instance.reference.getAttribute('data-info-label') ?? 'Marker note');
      },
    });
    const treatments = delegate(article, {
      ...markerOptions, target: treatmentMark, trigger: 'mouseenter focusin click',
      content: reference => treatmentContent(reference, article),
      onShow(instance) {
        options.onShow?.(instance);
        instance.setContent(treatmentContent(instance.reference, article));
        instance.popper.querySelector('[role="dialog"]')?.setAttribute('aria-label', 'Treatment details');
        const focused = document.activeElement;
        if (focused instanceof HTMLElement && instance.reference.contains(focused)) markerOrigin = focused;
        else if (focusRequested !== instance.reference) markerOrigin = undefined;
      },
    });
    // Auto-links are resolved after the remark mark is reconstructed. Only
    // add button semantics to standalone marks; linked ones use their native
    // anchor for keyboard activation, avoiding nested interactive elements.
    const prepareTreatmentTargets = () => {
      article.querySelectorAll<HTMLElement>(treatmentMark).forEach(reference => {
        const links = treatmentLinks(reference);
        if (!links.length && !reference.querySelector('a[href], button, input, select, textarea, [tabindex]')) {
          reference.tabIndex = 0;
          reference.setAttribute('role', 'button');
          reference.setAttribute('aria-haspopup', 'dialog');
        } else {
          if (reference.getAttribute('role') === 'button') {
            reference.removeAttribute('tabindex');
            reference.removeAttribute('role');
            reference.removeAttribute('aria-haspopup');
          }
          links.forEach(link => link.setAttribute('aria-haspopup', 'dialog'));
        }
      });
    };
    prepareTreatmentTargets();
    const observer = new MutationObserver(prepareTreatmentTargets);
    observer.observe(article, { childList: true, subtree: true });
    const activateMarker = (event: MouseEvent) => {
      if (event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
      const target = event.target instanceof Element ? event.target.closest<HTMLElement>(interactiveMarker) : null;
      if (!target) return;
      const instance = (target as ReferenceElement)._tippy;
      if (!instance) return;
      event.preventDefault();
      // Native focus/hover and click may schedule competing Tippy updates.
      // Resolve an explicit activation immediately, including after Escape.
      instance.clearDelayTimeouts();
      if (pinnedMarker === instance && instance.state.isVisible && event.detail !== 0) {
        instance.hide();
        return;
      }
      pinnedMarker = instance;
      if (event.detail === 0) {
        const origin = event.target instanceof Element ? event.target.closest<HTMLElement>('a[href], [role="button"]') : null;
        markerOrigin = origin ?? target;
        focusRequested = target;
      }
      instance.show();
      if (focusRequested === target && instance.state.isShown) focusMarker(instance);
    };
    const activateLegacyTreatmentKey = (event: KeyboardEvent) => {
      const target = event.target;
      if (!(target instanceof HTMLElement) || !target.matches(`${treatmentMark}[role="button"]`)) return;
      if (event.key === 'Enter' || event.key === ' ') {
        event.preventDefault();
        target.click();
      }
    };
    article.addEventListener('click', activateMarker);
    article.addEventListener('keydown', activateLegacyTreatmentKey);
    const dismiss = (event: KeyboardEvent) => {
      if (event.key !== 'Escape' || !active) return;
      const instance = active;
      if (instance.reference.matches(interactiveMarker) && instance.popper.contains(document.activeElement)) markerOrigin?.focus();
      // Restoring focus to the reference must not schedule a new popup.
      instance.clearDelayTimeouts();
      instance.hide();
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
      if (active?.popper.contains(link)) active.hide();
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
      article.removeEventListener('click', activateMarker);
      article.removeEventListener('keydown', activateLegacyTreatmentKey);
      observer.disconnect();
      previews.destroy();
      information.destroy();
      formattedInformation.destroy();
      treatments.destroy();
    };
  }, []);
  return <article ref={container} className={className}>{children}</article>;
}
