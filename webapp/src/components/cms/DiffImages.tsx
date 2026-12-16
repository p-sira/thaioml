'use client';

import { useEffect, useState } from 'react';
import type { Editor } from '@tiptap/core';
import type { Node } from '@tiptap/pm/model';
import { ArticleImageDialog } from '@/components/ArticleImage';
import { parseArticleImagePath } from '@/lib/article-media';
import { parseImageAttribution } from '@/lib/image-attribution';
import { watchFigureImage, wrapFigureImage } from '@/lib/figure-loading';

export type DiffImage = { node: Node; pos: number };
type ImageSide = { images: DiffImage[]; revision?: string; historical?: boolean; label?: string; kind?: 'removed' | 'added' };

function imageFigure(node: Node, { revision, historical, label, kind }: ImageSide, cleanups: (() => void)[], comparison?: Node) {
  const { src, alt, title } = node.attrs;
  const media = parseArticleImagePath(src);
  const figure = document.createElement('span');
  figure.className = 'article-media article-diff-image' + (kind ? ` article-diff-image-${kind}` : '');
  if (media) figure.dataset.imageSize = media.size;
  if (label) {
    const heading = document.createElement('span');
    heading.className = 'article-diff-image-label';
    heading.textContent = label;
    figure.append(heading);
  }
  const attribution = parseImageAttribution(title || '');
  const caption = attribution?.caption ?? title;
  if (media && (!historical || revision)) {
    const button = document.createElement('button');
    button.type = 'button';
    button.className = 'article-media-trigger';
    button.dataset.diffImage = title || '';
    button.setAttribute('aria-label', `Enlarge ${label ? label.toLowerCase() + ' ' : ''}image and view credits: ${alt || 'Image'}`);
    button.setAttribute('aria-haspopup', 'dialog');
    const image = document.createElement('img');
    image.alt = alt || '';
    image.loading = 'lazy';
    image.decoding = 'async';
    image.referrerPolicy = 'no-referrer';
    image.src = revision ? `${media.path}?revision=${encodeURIComponent(revision)}` : media.path;
    const frame = wrapFigureImage(image, alt || (historical ? 'Historical image unavailable' : 'Image unavailable'));
    button.append(frame);
    cleanups.push(watchFigureImage(frame));
    figure.append(button);
  } else {
    const unavailable = document.createElement('span');
    unavailable.className = 'article-diff-image-unavailable';
    unavailable.textContent = media ? 'Historical image unavailable' : `Unmanaged image: ${alt || src}`;
    figure.append(unavailable);
  }
  if (caption) {
    const text = document.createElement('span');
    text.className = 'article-media-caption';
    text.textContent = caption;
    figure.append(text);
  }
  // Show the changed fields on both sides of a one-to-one comparison. The
  // modal still exposes the complete attribution for every managed image.
  if (comparison) {
    const other = parseImageAttribution(comparison.attrs.title || '');
    const otherMedia = parseArticleImagePath(comparison.attrs.src);
    const fields = [
      ['Alternative text', alt, comparison.attrs.alt],
      ['Display size', media?.size, otherMedia?.size],
      ['Creator', attribution?.creator, other?.creator],
      ['Source', attribution?.source, other?.source],
      ['License', attribution?.license, other?.license],
      ['Notes', attribution?.notes, other?.notes],
    ];
    const details = document.createElement('span');
    details.className = 'article-diff-image-details';
    for (const [field, value, previous] of fields) {
      if ((value || '') === (previous || '')) continue;
      const row = document.createElement('span');
      row.textContent = `${field}: ${value || '—'}`;
      details.append(row);
    }
    if (details.childElementCount) figure.append(details);
  }
  return figure;
}

/** Widgets are view-only; the document retains its original Markdown nodes. */
const groupCleanups = new WeakMap<HTMLElement, (() => void)[]>();
export function diffImageGroup(sides: ImageSide[]) {
  const group = document.createElement('span');
  const cleanups: (() => void)[] = [];
  groupCleanups.set(group, cleanups);
  group.className = sides.length === 2 ? 'article-diff-images article-diff-image-pair' : 'article-diff-images';
  const oneToOne = sides.length === 2 && sides.every(side => side.images.length === 1);
  for (const [index, side] of sides.entries()) {
    const column = document.createElement('span');
    column.className = 'article-diff-image-column';
    for (const { node } of side.images) column.append(imageFigure(node, side, cleanups, oneToOne ? sides[1 - index].images[0].node : undefined));
    group.append(column);
  }
  return group;
}

export function destroyDiffImageGroup(dom: globalThis.Node) {
  if (dom instanceof HTMLElement) {
    groupCleanups.get(dom)?.forEach(cleanup => cleanup());
    groupCleanups.delete(dom);
  }
}

export function DiffImageGestures({ editor }: { editor: Editor }) {
  const [image, setImage] = useState<{ src: string; alt: string; title: string } | null>(null);
  useEffect(() => {
    const dom = editor.view.dom;
    function open(event: MouseEvent) {
      const button = event.target instanceof Element ? event.target.closest<HTMLButtonElement>('button[data-diff-image]') : null;
      const img = button?.querySelector('img');
      if (!button || !img || button.disabled) return;
      event.preventDefault();
      setImage({ src: img.getAttribute('src') || '', alt: img.alt, title: button.dataset.diffImage || '' });
    }
    dom.addEventListener('click', open);
    return () => dom.removeEventListener('click', open);
  }, [editor]);
  return image && <ArticleImageDialog {...image} onClose={() => setImage(null)} />;
}
