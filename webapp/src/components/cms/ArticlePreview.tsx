'use client';

import Calculator from '@/components/Calculator';
import { calculatorSchema } from '@/lib/calculator';
import { useEffect, useMemo, useRef, type ComponentPropsWithoutRef } from 'react';
import { createPortal } from 'react-dom';
import { Fragment, jsx, jsxs } from 'react/jsx-runtime';
import { unified } from 'unified';
import remarkParse from 'remark-parse';
import remarkGfm from 'remark-gfm';
import remarkRehype from 'remark-rehype';
import { toJsxRuntime } from 'hast-util-to-jsx-runtime';
import type { Root } from 'hast';
import { remarkCitations } from '@/lib/remark-citations';
import { remarkArticleTables } from '@/lib/remark-article-tables';
import { remarkArticleMarks } from '@/lib/remark-article-marks';
import { remarkArticleTitle } from '@/lib/remark-article-title';
import { rehypeArticleSections } from '@/lib/rehype-article-sections';
import { flexiTableHandlers } from '@motolab/remark-flexi-table';
import { remarkThaiOMLLinker } from '@/lib/remark-thaioml-linker';
import { articlePreviewAttributes, libraryOrigin } from '@/lib/article-preview';
import { studioLinkedArticleHref } from '@/lib/studio-article-route';
import { articleSlug, parseArticleImagePath } from '@/lib/article-media';
import { figureTimeoutMs } from '@/lib/figure-loading';
import type { TerminologyIndex } from '@/lib/terminology';
import ArticleAbstractPreviews from '@/components/ArticleAbstractPreviews';
import ArticleListItem from '@/components/ArticleListItem';
import ManagedArticleImage from '@/components/ArticleImage';
import terminology from '../../../.source/terminology.json';
import catalog from '../../../public/studio-articles.json';

const publishedArticles: readonly { path: string; data: { title: string; abstract?: string } }[] = catalog;
const articles = new Map(publishedArticles.map(({ path, data: { title, abstract } }) => [`/${path.replace(/\.mdx?$/, '')}`, { title, abstract }]));

// Parse Markdown as data. Never evaluate draft MDX, HTML or JavaScript.
const processor = unified().use(remarkParse).use(remarkGfm)
  .use(remarkArticleTitle, { preview: true }).use(remarkArticleTables).use(remarkArticleMarks)
  .use(remarkCitations).use(remarkThaiOMLLinker, terminology as TerminologyIndex)
  .use(remarkRehype, {
    handlers: {
      ...flexiTableHandlers(),
      // Only the citation plugin produces this node; raw draft MDX is not parsed.
      mdxJsxTextElement(state, node) {
        return { type: 'element', tagName: 'sup', properties: {}, children: state.all(node) };
      },
    },
  }).use(rehypeArticleSections, { preview: true });

function safeUrl(value: string | undefined, path: string, image = false) {
  if (!value) return;
  if (!image && value.startsWith('#')) return value;
  try {
    const url = new URL(value, libraryOrigin + path);
    if (!['http:', 'https:', ...(image ? [] : ['mailto:', 'tel:'])].includes(url.protocol) || url.username || url.password) return;
    return url.origin === libraryOrigin ? `${url.pathname}${url.search}${url.hash}` : url.href;
  } catch { return; }
}

export default function ArticlePreview({ body, metadata, filePath, onPrintComplete }: {
  body: string;
  metadata: Record<string, unknown>;
  filePath: string;
  onPrintComplete?: (error?: string) => void;
}) {
  const path = `/articles/${articleSlug(filePath)}`;
  const result = useMemo(() => {
    try {
      const file = { value: body, data: { thaiomlArticleData: metadata } };
      const tree = processor.runSync(processor.parse(file), file) as Root;
      return { tree };
    } catch (error) {
      return { error: error instanceof Error ? error.message : 'Unable to render this draft.' };
    }
  }, [body, metadata]);

  const printRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!onPrintComplete || !printRef.current) return;
    if (result.error) {
      onPrintComplete(`Unable to print article: ${result.error}`);
      return;
    }

    const images = Array.from(printRef.current.querySelectorAll('img'));
    for (const image of images) image.loading = 'eager';
    let cancelled = false;
    const afterPrint = () => onPrintComplete();
    function print() {
      if (cancelled) return;
      cancelled = true;
      clearTimeout(timeout);
      window.addEventListener('afterprint', afterPrint, { once: true });
      window.print();
    }
    const timeout = window.setTimeout(print, figureTimeoutMs);
    void Promise.allSettled(images.map(image => image.decode())).then(print);
    return () => {
      cancelled = true;
      clearTimeout(timeout);
      window.removeEventListener('afterprint', afterPrint);
    };
  }, [onPrintComplete, result.error]);

  function Link({ href, ...props }: ComponentPropsWithoutRef<'a'>) {
    const destination = safeUrl(href, path);
    const attributes = articlePreviewAttributes(destination, path, target => {
      const data = articles.get(target);
      return data?.title ? { title: data.title, abstract: data.abstract } : undefined;
    });
    const hrefInStudio = onPrintComplete ? destination : studioLinkedArticleHref(destination) ?? destination;
    return <a {...props} {...attributes} href={hrefInStudio} target={destination?.startsWith('#') ? undefined : '_blank'} rel="noopener noreferrer" />;
  }
  function Image({ src, alt, title }: ComponentPropsWithoutRef<'img'>) {
    const destination = safeUrl(typeof src === 'string' ? src : undefined, path, true);
    if (!destination) return null;
    // Keep the authenticated media route so private draft images are visible.
    /* eslint-disable @next/next/no-img-element */
    const managed = parseArticleImagePath(destination);
    if (!managed) return <img src={destination} alt={alt ?? ''} loading="lazy" decoding="async" referrerPolicy="no-referrer" />;
    return <ManagedArticleImage src={managed.path} alt={alt ?? ''} title={title} size={managed.size} />;
    /* eslint-enable @next/next/no-img-element */
  }
  function Table(props: ComponentPropsWithoutRef<'table'>) {
    return <div className="my-4 overflow-x-auto"><table {...props} className="my-0" /></div>;
  }

  const calculator = metadata.content_type === 'calculator' && calculatorSchema.safeParse(metadata.calculator);
  const preview = <div className="w-full max-w-5xl mx-auto px-4 sm:px-6 lg:px-8 py-8 sm:py-10 print:max-w-none print:p-0">
    {result.tree ? <ArticleAbstractPreviews className="prose prose-slate dark:prose-invert max-w-none prose-headings:text-foreground prose-headings:font-semibold prose-p:text-foreground prose-p:leading-relaxed prose-code:text-foreground prose-code:bg-foreground/10 prose-code:rounded prose-code:px-1 prose-pre:bg-foreground/5 prose-pre:border prose-pre:border-foreground/10 prose-blockquote:border-foreground/30 prose-blockquote:text-foreground/70 prose-strong:text-foreground prose-li:text-foreground prose-h1:mb-5 prose-h2:mt-7 prose-h2:mb-3 prose-h3:mt-5 prose-h3:mb-2 prose-li:my-1">
      {typeof metadata.title === 'string' && <h1>{metadata.title}</h1>}
      {calculator && (calculator.success ? <Calculator key={JSON.stringify(calculator.data)} config={calculator.data} />
        : <p role="alert">Add a valid calculator in Advanced Markdown to preview it.</p>)}
      {toJsxRuntime(result.tree, { Fragment, jsx, jsxs, components: { a: Link, img: Image, li: ArticleListItem, table: Table } })}
    </ArticleAbstractPreviews> : <p role="alert" className="text-sm text-red-600 whitespace-pre-line">Preview unavailable: {result.error}</p>}
  </div>;
  return onPrintComplete
    ? createPortal(<div ref={printRef} className="article-page studio-print hidden">{preview}</div>, document.body)
    : preview;
}
