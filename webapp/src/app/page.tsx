import { ArrowRight, ChevronRight } from 'lucide-react'
import Link from 'next/link'
import { goToRandomArticle } from './actions/randomArticle'
import { LibrarySearchBox } from '@/components/LibrarySearchBox'
import { TrendingArticles } from '@/components/TrendingArticles'
import { articles } from '@/lib/library-catalog'
import { homeMetadata } from '@/lib/social-metadata'
import { TRENDING_ARTICLE_LIMIT } from '@/lib/trending-articles'
import { disciplineHubs } from '@/lib/discipline-hubs'
import type { ArticlePublication } from '@/lib/article-publication'
import publications from '../../.source/article-publications.json'

export const dynamic = 'force-static';
export const revalidate = 86400;
export const metadata = homeMetadata;

const hubLinkClass = 'flex min-h-11 items-center rounded-md px-2 py-2 text-sm text-foreground hover:bg-foreground/5 hover:underline underline-offset-4 focus-visible:outline-2 focus-visible:outline-accent';

export default async function Home() {
  const articleUrls = new Set(articles.map(article => article.url));
  const divisions = disciplineHubs.map(({ division, overview, sections }) => ({
    division,
    overviewHref: `/articles/${overview.slug}`,
    hubs: [overview, ...sections]
      .map(({ title, slug }) => ({ title, href: `/articles/${slug}` }))
      .filter(({ href }) => articleUrls.has(href)),
  })).filter(({ hubs }) => hubs.length > 0);
  const clinicalDivisions = divisions.filter(({ division }) => division !== 'Medical Science');
  const otherClinicalHubs = clinicalDivisions.flatMap(({ hubs }) => hubs.length === 1 ? hubs : []);
  const disciplineGroups = [
    ...clinicalDivisions.filter(({ hubs }) => hubs.length > 1),
    ...(otherClinicalHubs.length > 0 ? [{
      division: 'Other clinical disciplines',
      overviewHref: undefined,
      hubs: otherClinicalHubs,
    }] : []),
    ...divisions.filter(({ division }) => division === 'Medical Science'),
  ];
  const suggestedArticles = articles
    .map(({ path, url, data }) => ({
      url,
      title: data.title,
      published: (publications as Record<string, ArticlePublication>)[path.slice('articles/'.length)]?.first_published ?? '',
    }))
    .sort((a, b) => b.published.localeCompare(a.published) || a.title.localeCompare(b.title) || a.url.localeCompare(b.url))
    .slice(0, TRENDING_ARTICLE_LIMIT)
    .map(({ url, title }) => ({ url, title }));

  return (
    <div className="flex-1 flex flex-col items-center bg-background min-h-screen">
      {/* Main Hero / Search Area */}
      <main className="flex-1 flex flex-col items-center justify-center w-full max-w-4xl px-6 py-20 text-center">
        <h1 className="text-4xl md:text-5xl font-extrabold text-foreground tracking-tight mb-2">
          Open Medical Library of Thailand
        </h1>
        <p className="text-lg text-foreground/70 mb-10 max-w-3xl">
          ThaiOML is a public digital library designed to provide medical students with open access to high-quality, polyhierarchically-linked medical education.
        </p>

        {/* Search and Random Article */}
        <div className="flex w-full max-w-2xl items-stretch gap-3">
          <LibrarySearchBox articleCount={articles.length} />

          <form action={goToRandomArticle} className="flex shrink-0 items-center">
            <button
              type="submit"
              aria-label="I'm feeling lucky – random article"
              title="Random article"
              className="flex size-14 items-center justify-center rounded-full border border-foreground/20 bg-background text-foreground shadow-sm hover:bg-foreground/5 hover:shadow-md transition focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-foreground"
            >
              <svg className="size-6" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                <path d="M12 2.5 21 7.5V16.5L12 21.5 3 16.5V7.5L12 2.5Z M3 7.5 12 12.5 21 7.5 M12 12.5V21.5" />
                <g fill="currentColor" stroke="none">
                  <circle cx="12" cy="7.5" r="1.15" />
                  <circle cx="5.8" cy="11.7" r="1" />
                  <circle cx="9.2" cy="17.1" r="1" />
                  <circle cx="18.4" cy="11.2" r="1" />
                  <circle cx="16.5" cy="14.4" r="1" />
                  <circle cx="14.6" cy="17.5" r="1" />
                </g>
              </svg>
            </button>
          </form>
        </div>

        <TrendingArticles suggestedArticles={suggestedArticles} />

        {divisions.length > 0 && <nav aria-labelledby="disciplines-heading" className="mt-12 w-full max-w-2xl">
          <h2 id="disciplines-heading" className="mb-4 text-left text-lg font-semibold text-foreground-strong">
            Browse by discipline
          </h2>
          <div className="divide-y divide-border border-y border-border text-left">
            {disciplineGroups.map(({ division, overviewHref, hubs }) => {
              const sections = hubs.filter(({ href }) => href !== overviewHref);
              if (!sections.length && overviewHref) {
                return (
                  <Link key={division} href={overviewHref} prefetch={false} className={hubLinkClass}>
                    {division}<ArrowRight aria-hidden className="ml-auto size-4" />
                  </Link>
                );
              }

              return (
                <details key={division} open={division === 'Medicine'} className="group relative">
                  <summary className="flex min-h-13 cursor-pointer list-none items-center gap-2 rounded-md px-2 py-3 sm:group-open:pr-28 hover:bg-foreground/5 focus-visible:outline-2 focus-visible:outline-accent [&::-webkit-details-marker]:hidden">
                    <ChevronRight aria-hidden className="size-4 shrink-0 text-foreground-muted group-open:rotate-90" />
                    <span className="font-semibold text-foreground-strong">{division}</span>
                    <span className="ml-auto shrink-0 text-sm text-foreground-muted group-open:hidden">
                      {sections.length} {sections.length === 1 ? 'section' : 'sections'}
                    </span>
                  </summary>
                  {overviewHref && articleUrls.has(overviewHref) && (
                    <Link
                      href={overviewHref}
                      prefetch={false}
                      className={`${hubLinkClass} ml-6 w-fit gap-1 font-medium sm:absolute sm:top-1 sm:right-0`}
                    >
                      <span className="sr-only">{division} </span>Overview
                      <ArrowRight aria-hidden className="size-4" />
                    </Link>
                  )}
                  <ul className="pb-3 pl-6 sm:columns-2 sm:gap-6">
                    {sections.map(({ title, href }) => (
                      <li key={href} className="break-inside-avoid">
                        <Link prefetch={false} href={href} className={hubLinkClass}>{title}</Link>
                      </li>
                    ))}
                  </ul>
                </details>
              );
            })}
          </div>
        </nav>}
      </main>

      {/* Contributors and Sponsors */}
      <section className="w-full py-16 border-t border-foreground/10 bg-foreground/5">
        <div className="max-w-6xl mx-auto px-6 text-center">
          <h3 className="text-lg font-semibold text-foreground/80 mb-6">Supported by Contributors & Sponsors</h3>
          <div className="flex flex-wrap justify-center items-center gap-8 mb-8 opacity-60 grayscale">
            {/* Placeholder for organization logos */}
            <div className="h-8 w-32 bg-foreground/20 rounded-md"></div>
            <div className="h-8 w-24 bg-foreground/20 rounded-md"></div>
            <div className="h-8 w-40 bg-foreground/20 rounded-md"></div>
            <div className="h-8 w-28 bg-foreground/20 rounded-md"></div>
          </div>
          <p className="text-sm text-foreground/60">
            Contact info@thaioml.org for an opportunity to collaborate.
          </p>
        </div>
      </section>

    </div>
  )
}
