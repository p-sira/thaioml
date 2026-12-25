import catalog from '../../public/studio-articles.json';

// Runtime routes share Studio's published metadata without loading compiled MDX.
export const articles = (catalog as { path: string; data: { title: string; content_type?: string; synonyms?: string[]; abstract?: string } }[])
  .map(({ path, data }) => ({ path, url: '/' + path.replace(/\.md$/, ''), data }));
