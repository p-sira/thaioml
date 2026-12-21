import fs from 'node:fs';
import path from 'node:path';
import { parseArticleDocument } from './article-document';
import { explicitSnomedLinks } from './explicit-snomed-links';
import { defaultLibraryRedirects, redirectDestination, type LibraryRedirects } from './library-redirects';
import { articleConceptId, terminologyLinks, terminologyTarget, type TerminologyIndex } from './terminology';

/** Build-only: never shipped as a filesystem dependency of public pages. */
export function buildTerminologyIndex(contentDir: string, redirects: LibraryRedirects = defaultLibraryRedirects): TerminologyIndex {
  const index: TerminologyIndex = Object.create(null);
  const files: string[] = [];
  const collect = (dir: string) => {
    for (const entry of fs.readdirSync(dir, { withFileTypes: true }).sort((a, b) => a.name.localeCompare(b.name))) {
      // Editorial drafts must never become public destinations or stub references.
      if (entry.name === 'editorial') continue;
      const fullPath = path.join(dir, entry.name);
      if (entry.isDirectory()) collect(fullPath);
      else if (/\.mdx?$/.test(entry.name)) files.push(fullPath);
    }
  };
  collect(contentDir);

  for (const file of files) {
    const { data, content } = parseArticleDocument(fs.readFileSync(file, 'utf8'));
    const relative = path.relative(contentDir, file).replace(/\\/g, '/').replace(/\.mdx?$/, '');
    const url = `/${relative.replace(/(^|\/)index$/, '')}`.replace(/\/$/, '') || '/';
    const title = String(data.title || relative);
    const ownId = articleConceptId(data);
    if (ownId && relative.startsWith('articles/')) {
      const existing = index[ownId];
      if (existing?.article && existing.article !== url) {
        throw new Error(`Duplicate concept ${ownId}: ${existing.article} and ${url}.`);
      }
      index[ownId] = { id: ownId, label: title, references: existing?.references ?? [], article: url };
    }
    const addReference = (id: string, label: string) => {
      if (id === ownId) return;
      const concept = index[id] ??= { id, label: label || `SNOMED CT ${id}`, references: [] };
      if (!concept.references.some(reference => reference.url === url)) concept.references.push({ url, title });
    };
    for (const [phrase, target] of Object.entries(terminologyLinks(data.snomed_links))) {
      const { id, label } = terminologyTarget(target);
      addReference(id, label || phrase);
    }
    for (const { id, label } of explicitSnomedLinks(content)) addReference(id, label);
  }
  for (const { from, to } of redirects.concepts) {
    const { target, fragment } = redirectDestination(to);
    const destination = index[target];
    if (!destination?.article) continue;
    const entry = index[from] ??= { id: from, label: destination.label, references: [] };
    entry.article = destination.article + fragment;
  }
  return index;
}
