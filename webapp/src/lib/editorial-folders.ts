import type { ArticleData, EditorialArticle } from './editorial';

const ID = 'Infectious Diseases';
const MICRO = 'Microbiology';
const SYSTEM = 'Infections by system';
const ANTIMICROBIALS = 'Antimicrobials';

export const EDITORIAL_DIVISIONS = [ID, MICRO, 'Pharmacology'] as const;
export const EDITORIAL_SECTIONS = ['Bacteria', 'Viruses', 'Fungi', 'Protozoa', 'Helminths', SYSTEM, ANTIMICROBIALS] as const;
export const ALL_ARTICLES = 'all';
export const UNCATEGORIZED = 'uncategorized';

const key = (value: string) => value.trim().replace(/\s+/g, ' ').toLowerCase();
const aliases = new Map([
  ['infectious disease', ID],
  ['infectious diseases', ID],
  ['medical microbiology', MICRO],
  ['microbiology', MICRO],
  ['pharmacology', 'Pharmacology'],
  ['medical genetics', 'Medical Genetics'],
  ['clinical genetics', 'Medical Genetics'],
]);

export function editorialFolderValues(value: unknown): string[] {
  const values = Array.isArray(value) ? value : typeof value === 'string' ? value.split(',') : [];
  const distinct = new Map<string, string>();
  for (const item of values) {
    if (typeof item !== 'string' || !item.trim()) continue;
    const cleaned = item.trim().replace(/\s+/g, ' ');
    const label = aliases.get(key(cleaned)) || cleaned;
    if (!distinct.has(key(label))) distinct.set(key(label), label);
  }
  return [...distinct.values()];
}

const knownPaths = new Map<string, string[]>([
  [key(MICRO), [MICRO]],
  ...EDITORIAL_SECTIONS.slice(0, 5).map(label => [key(label), [MICRO, label]] as [string, string[]]),
  [key(SYSTEM), [ID, SYSTEM]],
  [key(ANTIMICROBIALS), [ID, ANTIMICROBIALS]],
  ['laboratory diagnosis', [MICRO, 'Laboratory diagnosis']],
]);

const parentPaths = new Map<string, string[]>([
  ['409822003', [MICRO, 'Bacteria']],
  ['49872002', [MICRO, 'Viruses']],
  ['414561005', [MICRO, 'Fungi']],
  ['417396000', [MICRO, 'Protozoa']],
  ['373249005', [ID, ANTIMICROBIALS]],
  ['419241000', [ID, ANTIMICROBIALS]],
  ['372701006', [ID, ANTIMICROBIALS]],
  ['373219008', [ID, ANTIMICROBIALS]],
]);

const systems: [string, string[]][] = [
  ['Respiratory', ['respiratory infection']],
  ['Central nervous', ['cns infection']],
  ['Cardiovascular', ['cardiovascular infection', 'cardiac infection']],
  ['Gastrointestinal', ['gastrointestinal']],
  ['Genitourinary', ['genitourinary', 'urinary tract infection']],
  ['Sexually transmitted', ['sexually transmitted infection', 'sexually transmitted infections', 'sti']],
  ['Skin', ['skin']],
  ['Musculoskeletal', ['musculoskeletal']],
  ['Congenital and neonatal', ['congenital infection', 'neonatal infection', 'torch']],
];

/** Restrict legacy tags to relevant concepts; a clinical mention alone is not membership. */
function tagPaths(data: ArticleData): string[][] {
  const tags = new Set(editorialFolderValues(data.tags).map(key));
  const has = (values: string[]) => values.some(tag => tags.has(tag));
  const specialties = editorialFolderValues(data.specialty).map(key);
  const type = typeof data.type === 'string' ? key(data.type) : '';
  const paths: string[][] = [];
  if (type === 'organism') {
    if (has(['bacteriology', 'anaerobic bacteria', 'anaerobe', 'spore-forming bacteria', 'spore-forming bacterium', 'branching bacteria', 'fastidious bacterium', 'intracellular bacterium', 'acid-fast bacteria', 'spirochete', 'ntm'])) paths.push([MICRO, 'Bacteria']);
    if (has(['virology', 'medical virology', 'orthopoxvirus', 'enterovirus', 'lentivirus', 'betacoronavirus', 'arbovirus', 'orthoebolavirus',
      'low-risk hpv', 'parechovirus', 'sedoreoviridae', 'retroviridae', 'orthomyxoviridae', 'orthomarburgvirus'])) paths.push([MICRO, 'Viruses']);
    if (has(['medical mycology', 'mycology'])) paths.push([MICRO, 'Fungi']);
    if (has(['helminths', 'nematodes', 'trematodes', 'cestodes'])) paths.push([MICRO, 'Helminths']);
    else if (has(['medical parasitology', 'protozoa'])) paths.push([MICRO, 'Protozoa']);
  }
  if (['substance', 'drug'].includes(type) && has([
    'antibacterial pharmacology', 'antiviral pharmacology', 'antifungal pharmacology',
    'antiparasitic pharmacology', 'antimicrobial pharmacology', 'antibacterial drugs',
    'antiviral drugs', 'antifungal drugs', 'antimalarial drugs', 'antiprotozoal drugs',
    'anthelmintic drugs', 'antimycobacterial drugs',
  ])) paths.push([ID, ANTIMICROBIALS]);
  if (['disorder', 'finding', 'clinical finding'].includes(type) && specialties.includes(key(ID))) {
    for (const [label, match] of systems) {
      if (has(match)) paths.push([ID, SYSTEM, label]);
    }
  }
  if (type === 'procedure' && has(['diagnostic microbiology', 'laboratory diagnosis'])) paths.push([MICRO, 'Laboratory diagnosis']);
  return paths;
}

export function articleFolderPaths(article: EditorialArticle): string[][] {
  const { data } = article;
  const divisions = editorialFolderValues(data.editorial_division);
  const specialties = editorialFolderValues(data.specialty);
  const paths = [...divisions, ...specialties].map(label => [label]);
  paths.push(...tagPaths(data), ...(article.collectionPaths || []));
  for (const parent of editorialFolderValues(data.parents)) {
    const path = parentPaths.get(parent);
    if (path) paths.push(path);
  }
  for (const section of editorialFolderValues(data.editorial_section)) {
    // Known sections have canonical locations. Custom sections support explicit
    // paths, or nest under a single editorial division when one is provided.
    const segments = section.split('/').flatMap(editorialFolderValues);
    const known = segments.length === 1 && knownPaths.get(key(segments[0]));
    if (known) paths.push(known);
    else if (segments.length > 1) paths.push(segments);
    else if (segments.length === 1) paths.push([divisions.length === 1 ? divisions[0] : 'Editorial sections', segments[0]]);
  }
  // Microbiology also belongs to the broader infectious diseases learning map.
  for (const path of [...paths]) {
    if (key(path[0]) === key(MICRO)) paths.push([ID, ...path]);
  }
  return paths;
}

export interface EditorialFolder {
  id: string;
  label: string;
  articles: Set<string>;
  children: EditorialFolder[];
}

/** Call only with articles already scoped to the viewer's permissions. */
export function buildEditorialFolders(articles: EditorialArticle[]): EditorialFolder {
  const root: EditorialFolder = { id: ALL_ARTICLES, label: 'All articles', articles: new Set(), children: [] };
  for (const article of articles) {
    root.articles.add(article.path);
    const paths = articleFolderPaths(article);
    if (!paths.length) {
      let folder = root.children.find(child => child.id === UNCATEGORIZED);
      if (!folder) {
        folder = { id: UNCATEGORIZED, label: 'Uncategorized', articles: new Set(), children: [] };
        root.children.push(folder);
      }
      folder.articles.add(article.path);
    }
    for (const path of paths) {
      let parent = root;
      for (const label of path) {
        const id = parent.id + '/' + encodeURIComponent(key(label));
        let folder = parent.children.find(child => child.id === id);
        if (!folder) {
          folder = { id, label, articles: new Set(), children: [] };
          parent.children.push(folder);
        }
        folder.articles.add(article.path);
        parent = folder;
      }
    }
  }
  const sort = (folder: EditorialFolder) => {
    folder.children.sort((a, b) => a.label.localeCompare(b.label));
    folder.children.forEach(sort);
  };
  sort(root);
  return root;
}

export function findEditorialFolder(root: EditorialFolder, id: string): EditorialFolder | undefined {
  if (root.id === id) return root;
  for (const child of root.children) {
    const found = findEditorialFolder(child, id);
    if (found) return found;
  }
}
