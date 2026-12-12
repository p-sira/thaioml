import MarkdownIt from 'markdown-it';
import type { ArticleData, EditorialArticle } from './editorial';

interface Collection {
  path: string[];
  type: string[];
  headings: RegExp;
}

const micro = (label: string, headings: RegExp): Collection => ({
  path: ['Microbiology', label], type: ['organism'], headings,
});
const drugs = (headings: RegExp): Collection => ({
  path: ['Infectious Diseases', 'Antimicrobials'], type: ['substance', 'drug', 'educational topic'], headings,
});
// These are the educational collections, not the general article crosslink graph.
// Only the named classification sections supply membership.
const hubs: Record<string, Collection> = {
  '409822003': micro('Bacteria', /^(Gram-positive bacteria|Gram-negative bacteria|Anaerobic bacteria|Other bacteria requiring special identification)$/i),
  '49872002': micro('Viruses', /^(DNA viruses|RNA viruses)$/i),
  '414561005': micro('Fungi', /^(Yeasts|Molds|Thermally dimorphic and other fungi)$/i),
  '417396000': micro('Protozoa', /^(Apicomplexans|Amebae and flagellated organisms|Ciliates)$/i),
  helminths: micro('Helminths', /^(Flatworms \(Platyhelminthes\)|Roundworms \(Nematoda\))$/i),
  '373249005': drugs(/^Major drug groups$/i),
  '419241000': drugs(/^(Cell-wall synthesis inhibitors|Protein synthesis inhibitors|Nucleic acid and membrane targets|Antimycobacterial drugs)$/i),
  '372701006': drugs(/^(Herpesviruses|Influenza|Hepatitis viruses|HIV|SARS-CoV-2)$/i),
  '373219008': drugs(/^Classification$/i),
  antiparasitics: drugs(/^Classification$/i),
  'infections-by-system': {
    path: ['Infectious Diseases', 'Infections by system'],
    type: ['disorder', 'finding', 'clinical finding'],
    headings: /^Clinical syndromes$/i,
  },
};

const markdown = new MarkdownIt();
const slug = (path: string) => path.split('/').pop()!.replace(/\.md$/, '');
const concept = (data: ArticleData) => String(data.snomed_id ?? data.id ?? '');
const keys = (article: EditorialArticle) => [concept(article.data), slug(article.path)].filter(Boolean);

export interface EditorialCollectionMembership {
  collection: Collection;
  hubPath: string;
  targets: Set<string>;
}

/** Read explicit Markdown links in the specified classification sections only. */
export function editorialCollectionMembership(article: EditorialArticle, body: string): EditorialCollectionMembership | undefined {
  const hubKey = [concept(article.data), slug(article.path)].find(id => Object.hasOwn(hubs, id));
  const collection = hubKey && hubs[hubKey];
  if (!collection) return;
  const tokens = markdown.parse(body, {});
  const targets = new Set<string>();
  let inSection = false;
  for (let i = 0; i < tokens.length; i++) {
    const token = tokens[i];
    if (token.type === 'heading_open' && token.tag === 'h1') inSection = false;
    if (token.type === 'heading_open' && token.tag === 'h2') {
      const inline = tokens[i + 1];
      const title = inline.children?.filter(child => child.type === 'text').map(child => child.content).join('') || inline.content;
      inSection = collection.headings.test(title);
    }
    if (!inSection || token.type !== 'inline') continue;
    for (const child of token.children || []) {
      if (child.type !== 'link_open') continue;
      const href = child.attrGet('href') || '';
      const match = /^(?:snomed:(\d+)|\/articles\/([a-z0-9_-]+)\/?(?:\.md)?)$/i.exec(href);
      if (match) targets.add(match[1] || match[2]);
    }
  }
  return { collection, hubPath: article.path, targets };
}

/** Inputs must have passed server access control. Return only scoped memberships. */
export function applyEditorialCollections(articles: EditorialArticle[], memberships: EditorialCollectionMembership[]): EditorialArticle[] {
  const accessible = new Set(articles.map(article => article.path));
  const visibleCollections = memberships.filter(membership => accessible.has(membership.hubPath));
  return articles.map(article => {
    const articleKeys = keys(article);
    const collectionPaths = visibleCollections.filter(({ collection, hubPath, targets }) =>
      article.path === hubPath || (typeof article.data.type === 'string' && collection.type.includes(article.data.type.toLowerCase().trim()) && articleKeys.some(id => targets.has(id))),
    ).map(({ collection }) => collection.path);
    return collectionPaths.length ? { ...article, collectionPaths } : article;
  });
}
