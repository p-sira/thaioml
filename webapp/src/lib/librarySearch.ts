import 'server-only';
import { source } from '@/lib/source';
import { createSearchAPI } from 'fumadocs-core/search/server';
import { articleSynonyms } from './article-synonyms';
import { articleConceptId } from './terminology';

export function exportLibrarySearch() {
  const documents = source.getPages().map(({ url, data }) => ({
    url,
    title: data.title,
    aliases: articleSynonyms([...(data.synonyms ?? []), articleConceptId(data)]),
    structuredData: data.structuredData,
  }));
  if (process.env.THAIOML_PACKAGE_SEARCH) return Response.json(documents);
  // Plain Next.js development and standalone builds use Fumadocs directly.
  return createSearchAPI('advanced', {
    indexes: documents.map(({ title, url, aliases, structuredData }) => ({
      id: url, title, url,
      structuredData: {
        ...structuredData,
        contents: [
          ...aliases.map(content => ({ content, heading: undefined })),
          ...structuredData.contents,
        ],
      },
    })),
  }).staticGET();
}
