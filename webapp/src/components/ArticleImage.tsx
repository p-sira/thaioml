'use client';

import { useState } from 'react';
import { Modal } from '@/components/ui/Modal';
import { parseImageAttribution } from '@/lib/image-attribution';
import type { ImageDisplaySize } from '@/lib/article-media';

function sourceUrl(source: string) {
  try {
    const url = new URL(source);
    if (['http:', 'https:'].includes(url.protocol) && !url.username && !url.password) return url.href;
  } catch { /* Original work or textual source */ }
}

function licenseUrl(license: string) {
  const cc = /^CC (BY(?:-[A-Z]+)*) (\d\.\d)$/.exec(license);
  if (cc) return `https://creativecommons.org/licenses/${cc[1].toLowerCase()}/${cc[2]}/`;
  if (license === 'CC0 1.0') return 'https://creativecommons.org/publicdomain/zero/1.0/';
}

function Detail({ value, href }: { value: string; href?: string }) {
  return href ? <a className="underline break-all" href={href} target="_blank" rel="noopener noreferrer">{value}</a> : <>{value}</>;
}

function LinkedText({ value }: { value: string }) {
  const parts = value.split(/(https?:\/\/[^\s<>"]+)/g);
  return <>{parts.map((part, index) => {
    if (index % 2 === 0) return part;
    let url = part.replace(/[.,;]+$/, '');
    while (url.endsWith(')') && (url.match(/\)/g)?.length ?? 0) > (url.match(/\(/g)?.length ?? 0)) url = url.slice(0, -1);
    return <span key={index}><Detail value={url} href={sourceUrl(url)} />{part.slice(url.length)}</span>;
  })}</>;
}

export function ArticleImageDialog({ src, alt, title, onClose }: { src: string; alt: string; title?: string; onClose: () => void }) {
  const attribution = parseImageAttribution(title ?? '');
  const caption = attribution?.caption ?? title;
  /* eslint-disable @next/next/no-img-element */
  return <Modal title="Image details" wide onClose={onClose}>
    <div className="p-4 space-y-3">
      <div className="mx-auto w-fit max-w-full">
        <img src={src} alt={alt} className="mx-auto max-w-full max-h-[65dvh] w-auto h-auto object-contain" referrerPolicy="no-referrer" />
        {caption && <p className="article-media-caption mt-1">{caption}</p>}
      </div>
      {attribution && <dl className="grid grid-cols-[auto_minmax(0,1fr)] gap-x-4 gap-y-1 text-foreground-muted break-words">
        <dt>Creator</dt><dd>{attribution.creator}</dd>
        <dt>Source</dt><dd><LinkedText value={attribution.source} /></dd>
        <dt>License</dt><dd><Detail value={attribution.license} href={licenseUrl(attribution.license)} /></dd>
        {attribution.notes && <><dt>Notes</dt><dd><LinkedText value={attribution.notes} /></dd></>}
      </dl>}
      <a href={src} className="underline" target="_blank" rel="noopener noreferrer">Open original image</a>
    </div>
  </Modal>;
  /* eslint-enable @next/next/no-img-element */
}

export default function ArticleImage({ src, alt, title, size }: { src: string; alt: string; title?: string; size: ImageDisplaySize }) {
  const [open, setOpen] = useState(false);
  const attribution = parseImageAttribution(title ?? '');
  const caption = attribution?.caption ?? title;
  /* eslint-disable @next/next/no-img-element */
  return <span className="article-media" data-image-size={size} role="group" aria-label={alt}>
    <button type="button" className="article-media-trigger" aria-label={`Enlarge image and view credits: ${alt}`} aria-haspopup="dialog" onClick={() => setOpen(true)}>
      <img src={src} alt={alt} loading="lazy" decoding="async" referrerPolicy="no-referrer" />
    </button>
    {caption && <span className="article-media-caption">{caption}</span>}
    {attribution && <span className="article-media-print-credits">Creator: {attribution.creator}; Source: {attribution.source}; License: {attribution.license}{licenseUrl(attribution.license) && ` (${licenseUrl(attribution.license)})`}{attribution.notes && `; Notes: ${attribution.notes}`}</span>}
    {open && <ArticleImageDialog src={src} alt={alt} title={title} onClose={() => setOpen(false)} />}
  </span>;
  /* eslint-enable @next/next/no-img-element */
}
