import { createSearchAPI } from 'fumadocs-core/search/server';
import { articles } from '@/lib/library-catalog';

// Legacy API for direct callers. The browser searches static files under
// /library-search/ without invoking this route.
export const { GET } = createSearchAPI('advanced', {
  indexes: articles.map(({ url, data }) => ({
    id: url,
    url,
    title: data.title,
    structuredData: {
      headings: [],
      contents: [...(data.synonyms ?? []), ...(data.abstract ? [data.abstract] : [])]
        .map(content => ({ content, heading: undefined })),
    },
  })),
});
