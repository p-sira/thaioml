import 'server-only';
import { source } from '@/lib/source';
import { createSearchAPI } from 'fumadocs-core/search/server';
import { articleSynonyms } from './article-synonyms';

export const librarySearch = createSearchAPI('advanced', {
  indexes: source.getPages().map(page => ({
    title: page.data.title,
    structuredData: {
      ...page.data.structuredData,
      contents: [
        ...articleSynonyms(page.data.synonyms).map(content => ({ content, heading: undefined })),
        ...page.data.structuredData.contents,
      ],
    },
    id: page.url,
    url: page.url,
  })),
});
