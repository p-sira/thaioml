import { goToRandomArticle } from './actions/randomArticle'
import { Search } from 'lucide-react'
import { TrendingArticles } from '@/components/TrendingArticles'

export const dynamic = 'force-static';
export const revalidate = 86400;

export default async function Home() {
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
          <form action="/search/" method="GET" className="min-w-0 flex-1 relative shadow-sm hover:shadow-md transition-shadow duration-200 rounded-full border border-foreground/20 bg-background focus-within:ring-2 focus-within:ring-foreground/20 focus-within:border-foreground/40">
            <div className="flex items-center py-4 pl-6 pr-16">
              <input
                type="text"
                name="q"
                aria-label="Search the medical library"
                placeholder="What are you learning today?"
                className="min-w-0 flex-1 bg-transparent outline-none text-foreground placeholder:text-foreground/50"
              />
              <button
                type="submit"
                aria-label="Submit search"
                className="absolute right-3 top-1/2 -translate-y-1/2 flex size-10 items-center justify-center rounded-full bg-foreground text-background hover:opacity-90 transition-opacity focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-foreground"
              >
                <Search className="size-5" />
              </button>
            </div>
          </form>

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

        <TrendingArticles />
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
