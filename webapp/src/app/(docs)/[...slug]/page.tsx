import { source } from '@/lib/source';
import Link from 'next/link';
import { notFound } from 'next/navigation';
import Calculator from '@/components/Calculator';
import ArticleCredits from '@/components/ArticleCredits';
import ShareLink from '@/components/ShareLink';
import ArticleTools, { PrintArticle } from '@/components/ArticleTools';
import ArticleContents from '@/components/ArticleContents';
import { getArticleCredits } from '@/lib/article-credits';
import reusedPages from '../../../../.source/reused-pages.json';
import publications from '../../../../.source/article-publications.json';
import type { ArticlePublication } from '@/lib/article-publication';
import ArticleAbstractPreviews from '@/components/ArticleAbstractPreviews';
import ArticleListItem from '@/components/ArticleListItem';
import ManagedArticleImage from '@/components/ArticleImage';
import ContributorRedirect from '@/components/ContributorRedirect';
import CookiePreferences from '@/components/CookiePreferences';
import { currentTermsVersion } from '@/lib/legal-terms';
import { articlePreviewAttributes, articlePreviewPath } from '@/lib/article-preview';
import { parseArticleImagePath, publicMediaPath } from '@/lib/article-media';
import { articleSocialMetadata } from '@/lib/social-metadata';
import { studioRevisionHref } from '@/lib/studio-article-route';
import type { canEditEditorialMetadata } from '@/lib/editorial-access';
import publishedArticles from '../../../../public/studio-articles.json';
import type { ComponentPropsWithoutRef } from 'react';

const publishedCatalog = publishedArticles as readonly { path: string; data: Parameters<typeof canEditEditorialMetadata>[0] }[];

export const dynamic = 'force-static';

export default async function Page(props: {
  params: Promise<{ slug: string[] }>;
}) {
  const params = await props.params;
  const page = source.getPage(params.slug);
  if (!page) notFound();

  const MDX = page.data.body;
  const isArticle = params.slug[0] === 'articles';
  const published = isArticle ? publishedCatalog.find(article => article.path === page.path) : undefined;
  const isPrivacyPolicy = params.slug.length === 1 && ['privacy-policy', 'privacy-policy-th'].includes(params.slug[0]);
  const isTerms = params.slug.length === 1 && ['terms-of-use', 'terms-of-use-th'].includes(params.slug[0]);
  const wideLayout = isArticle || isPrivacyPolicy || isTerms;
  const publication = isArticle ? (publications as Record<string, ArticlePublication>)[page.path.replace(/^articles\//, '')] : undefined;
  const toc = isArticle ? page.data.toc.filter(item => item.depth > 1) : [];
  const authors = isArticle ? getArticleCredits(page.data).authors.map(id => page.data.contributor_names?.[id]).filter(Boolean) : [];
  const citation = `${authors.length ? `${authors.join(', ')}. ` : ''}${page.data.title}. ThaiOML [Internet]${publication ? `. Version ${publication.version}. Updated ${publication.last_modified}` : ''}`;
  function SectionHeading({ level, children, ...props }: ComponentPropsWithoutRef<'h2'> & { level: 2 | 3 | 4 | 5 | 6 }) {
    const Heading = `h${level}` as const;
    return <Heading {...props} className={[props.className, 'article-section-heading'].filter(Boolean).join(' ')}>
      {children}
      {props.id && <ShareLink title={page!.data.title} path={`${page!.url}#${encodeURIComponent(props.id)}`} mode="section" />}
    </Heading>;
  }
  function ArticleLink({ href, ...props }: ComponentPropsWithoutRef<'a'>) {
    const attributes = articlePreviewAttributes(href, page!.url, path => {
      const target = source.getPageByUrl(path);
      return target?.data;
    });
    if (href?.startsWith('/articles/') && articlePreviewPath(href, page!.url)) {
      return <Link {...props} {...attributes} href={href} prefetch={false} />;
    }
    return <a {...props} {...attributes} href={href} />;
  }
  function ArticleImage(props: ComponentPropsWithoutRef<'img'>) {
    const { src, alt, title } = props;
    if (typeof src !== 'string') return null;
    const managed = parseArticleImagePath(src);
    // Use a native image: Next's optimizer cannot access authenticated
    // draft media. Published media is deployed as ordinary static assets.
    /* eslint-disable @next/next/no-img-element */
    if (!managed) return <img {...props} loading="lazy" alt={alt ?? ''} />;
    return <ManagedArticleImage src={publicMediaPath(managed.slug, managed.id)} alt={alt ?? ''} title={title} size={managed.size} />;
    /* eslint-enable @next/next/no-img-element */
  }

  function ArticleTable(props: ComponentPropsWithoutRef<'table'>) {
    return <div className="my-4 overflow-x-auto">
      <table {...props} className="my-0" />
    </div>;
  }

  return (
    <div className={`flex-1 w-full mx-auto ${wideLayout ? 'max-w-5xl px-4 sm:px-6 lg:px-8 py-8 sm:py-10' : 'max-w-3xl px-6 py-12'} ${isArticle ? 'article-page' : ''} ${toc.length ? 'xl:max-w-7xl xl:grid xl:grid-cols-[minmax(0,1fr)_14rem] xl:gap-8' : ''}`}>
      <div className="min-w-0">
      {params.slug.length === 1 && params.slug[0] === 'contribute' && <ContributorRedirect />}
      <ArticleAbstractPreviews key={page.url} className={`prose prose-slate dark:prose-invert max-w-none
        prose-headings:text-foreground prose-headings:font-semibold
        prose-p:text-foreground prose-p:leading-relaxed
        prose-code:text-foreground prose-code:bg-foreground/10 prose-code:rounded prose-code:px-1
        prose-pre:bg-foreground/5 prose-pre:border prose-pre:border-foreground/10
        prose-blockquote:border-foreground/30 prose-blockquote:text-foreground/70
        prose-strong:text-foreground prose-li:text-foreground
        ${isArticle ? 'prose-h1:mb-5 prose-h2:mt-7 prose-h2:mb-3 prose-h3:mt-5 prose-h3:mb-2 prose-li:my-1' : ''}`}>
        {isArticle && <>
          <h1>{page.data.title}</h1>
          <ArticleCredits metadata={page.data} publication={publication} compact actions={
            <ArticleTools
              title={page.data.title}
              path={page.url}
              citation={citation}
              version={publication?.version}
              revision={published && {
                href: studioRevisionHref(published.path),
                scope: {
                  editorial_division: published.data.editorial_division,
                  editorial_section: published.data.editorial_section,
                },
              }}
            />
          }>
            <ShareLink title={page.data.title} path={page.url} />
            <PrintArticle />
          </ArticleCredits>
          <ArticleContents items={toc} mobile />
          {page.data.calculator && <Calculator config={page.data.calculator} />}
        </>}
        <MDX components={{ a: ArticleLink, img: ArticleImage, table: ArticleTable, ...(isArticle ? { h2: props => <SectionHeading {...props} level={2} />, h3: props => <SectionHeading {...props} level={3} />, h4: props => <SectionHeading {...props} level={4} />, h5: props => <SectionHeading {...props} level={5} />, h6: props => <SectionHeading {...props} level={6} />, li: ArticleListItem } : {}) }} />
      </ArticleAbstractPreviews>
      {isTerms && <p className="mt-6 text-sm text-foreground-muted">{params.slug[0] === 'terms-of-use-th' ? 'รหัสฉบับ' : 'Revision'}: <code>{currentTermsVersion.slice(0, 12)}</code></p>}
      {isPrivacyPolicy && <div id="cookie-preferences" className="mt-6"><CookiePreferences thai={params.slug[0] === 'privacy-policy-th'} /></div>}
      {isArticle && <ArticleCredits metadata={page.data} publication={publication} />}
      </div>
      {isArticle && <ArticleContents items={toc} />}
    </div>
  );
}

export async function generateStaticParams() {
  // The explicit /stub/[id] route handles concept pages and redirects.
  const reused = new Set<string>(reusedPages);
  return source.generateParams().filter(({ slug }) => slug[0] !== 'stub' && !reused.has('/' + slug.join('/')));
}

export async function generateMetadata(props: {
  params: Promise<{ slug: string[] }>;
}) {
  const params = await props.params;
  const page = source.getPage(params.slug);
  if (!page) notFound();

  if (params.slug[0] === 'articles') {
    const publication = (publications as Record<string, ArticlePublication>)[page.path.replace(/^articles\//, '')];
    return articleSocialMetadata(page.data, page.url, publication);
  }

  return {
    title: page.data.title,
    description: page.data.description,
  };
}
