import { source } from '@/lib/source';
import { notFound } from 'next/navigation';
import ArticleCredits from '@/components/ArticleCredits';
import publications from '../../../../.source/article-publications.json';
import type { ArticlePublication } from '@/lib/article-publication';
import ArticleAbstractPreviews from '@/components/ArticleAbstractPreviews';
import ArticleListItem from '@/components/ArticleListItem';
import ContributorRedirect from '@/components/ContributorRedirect';
import { articlePreviewAttributes } from '@/lib/article-preview';
import { parseMediaPath, publicMediaPath } from '@/lib/article-media';
import type { ComponentPropsWithoutRef } from 'react';

export default async function Page(props: {
  params: Promise<{ slug: string[] }>;
}) {
  const params = await props.params;
  const page = source.getPage(params.slug);
  if (!page) notFound();

  const MDX = page.data.body;
  const isArticle = params.slug[0] === 'articles';
  const publication = isArticle ? (publications as Record<string, ArticlePublication>)[page.path.replace(/^articles\//, '')] : undefined;
  function ArticleHeading(props: ComponentPropsWithoutRef<'h1'>) {
    return <>
      <h1 {...props} />
      <ArticleCredits metadata={page!.data} publication={publication} compact />
    </>;
  }
  function ArticleLink(props: ComponentPropsWithoutRef<'a'>) {
    const attributes = articlePreviewAttributes(props.href, page!.url, path => {
      const target = source.getPageByUrl(path);
      return target?.data;
    });
    return <a {...props} {...attributes} />;
  }
  function ArticleImage(props: ComponentPropsWithoutRef<'img'>) {
    const { src, alt, title } = props;
    if (typeof src !== 'string') return null;
    const managed = parseMediaPath(src);
    // Use a native image: Next's optimizer cannot access authenticated
    // draft media. Published media is deployed as ordinary static assets.
    /* eslint-disable @next/next/no-img-element */
    if (!managed) return <img {...props} loading="lazy" alt={alt ?? ''} />;
    return <span className="article-media" role="group" aria-label={alt}>
      <img src={publicMediaPath(managed.slug, managed.id)} alt={alt ?? ''} loading="lazy" decoding="async" referrerPolicy="no-referrer" />
      {title && <span className="article-media-caption">{title}</span>}
    </span>;
    /* eslint-enable @next/next/no-img-element */
  }

  function ArticleTable(props: ComponentPropsWithoutRef<'table'>) {
    return <div className="my-4 overflow-x-auto">
      <table {...props} className="my-0" />
    </div>;
  }

  return (
    <div className={`flex-1 w-full mx-auto ${isArticle ? 'max-w-5xl px-4 sm:px-6 lg:px-8 py-8 sm:py-10' : 'max-w-3xl px-6 py-12'}`}>
      {params.slug.length === 1 && params.slug[0] === 'contribute' && <ContributorRedirect />}
      <ArticleAbstractPreviews key={page.url} className={`prose prose-slate dark:prose-invert max-w-none
        prose-headings:text-foreground prose-headings:font-semibold
        prose-p:text-foreground prose-p:leading-relaxed
        prose-code:text-foreground prose-code:bg-foreground/10 prose-code:rounded prose-code:px-1
        prose-pre:bg-foreground/5 prose-pre:border prose-pre:border-foreground/10
        prose-blockquote:border-foreground/30 prose-blockquote:text-foreground/70
        prose-strong:text-foreground prose-li:text-foreground
        ${isArticle ? 'prose-h1:mb-5 prose-h2:mt-7 prose-h2:mb-3 prose-h3:mt-5 prose-h3:mb-2 prose-li:my-1' : ''}`}>
        <MDX components={{ a: ArticleLink, img: ArticleImage, ...(isArticle ? { h1: ArticleHeading, li: ArticleListItem, table: ArticleTable } : {}) }} />
      </ArticleAbstractPreviews>
      {isArticle && <ArticleCredits metadata={page.data} publication={publication} />}
    </div>
  );
}

export async function generateStaticParams() {
  return source.generateParams();
}

export async function generateMetadata(props: {
  params: Promise<{ slug: string[] }>;
}) {
  const params = await props.params;
  const page = source.getPage(params.slug);
  if (!page) notFound();

  return {
    title: page.data.title,
    description: page.data.description,
  };
}
