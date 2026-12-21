import { Search } from 'lucide-react';
import Form from 'next/form';
import type { FormEventHandler } from 'react';

export function LibrarySearchBox({ articleCount, query = '', onSubmit }: {
  articleCount: number;
  query?: string;
  onSubmit?: FormEventHandler<HTMLFormElement>;
}) {
  return (
    <Form action="/search/" role="search" onSubmit={onSubmit} className="min-w-0 flex-1 relative shadow-sm hover:shadow-md transition-shadow duration-200 rounded-full border border-foreground/20 bg-background focus-within:ring-2 focus-within:ring-foreground/20 focus-within:border-foreground/40">
      <div className="flex items-center py-4 pl-6 pr-16">
        <input
          type="text"
          name="q"
          defaultValue={query}
          maxLength={200}
          aria-label="Search the medical library"
          placeholder={`Search ${articleCount.toLocaleString('en-US')} articles`}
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
    </Form>
  );
}
