import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { parseArticleDocument, parseHistoricalArticleDocument } from './article-document';
import { articleRevisionFingerprint } from './editorial-review';
import type { ArticlePublication } from './article-publication';
import type { ArticleRevision } from './article-comparison';
import { renamedArticles } from './renamed-articles';

export interface PublishedVersion extends ArticleRevision {
  oid: string;
  commit?: string;
}

interface Revision {
  file: string;
  oid: string;
  date: string;
  commit: string;
}

/** Walk first-parent publication commits, using their UTC committer dates. */
export const publishedArticleDirectory = 'articles';
export const publishedMediaDirectory = 'media/articles';

/** A separate, pinned Git repository supplies the published history in production. */
export function publicArticleHistory(directory: string, repository?: string): Revision[] {
  if (!repository && !fs.existsSync(directory)) return [];
  const output = execFileSync('git', [
    'log', '--first-parent', '--diff-merges=first-parent', '--reverse',
    '--format=commit:%H:%cI', '--raw', '--no-abbrev', '--no-renames', '-z',
    ...(repository ? [`--relative=${publishedArticleDirectory}`, 'HEAD', '--', publishedArticleDirectory] : ['--relative', '--', '.']),
  ], { cwd: repository ?? directory, encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 });
  const fields = output.split('\0');
  const renamedFiles = new Map<string, string>();
  for (const [oldSlug, slug] of Object.entries(renamedArticles)) {
    const oldFile = `${oldSlug}.md`;
    const newFile = `${slug}.md`;
    if (fs.existsSync(path.join(directory, newFile)) && !fs.existsSync(path.join(directory, oldFile))) {
      renamedFiles.set(oldFile, newFile);
    }
  }
  const revisions: Revision[] = [];
  let date = '';
  let commit = '';
  for (let i = 0; i < fields.length; i++) {
    const field = fields[i].trim();
    if (field.startsWith('commit:')) {
      const match = /^commit:([a-f0-9]{40,64}):(.+)$/.exec(field);
      if (!match) throw new Error('Invalid article history commit.');
      commit = match[1];
      date = new Date(match[2]).toISOString();
      continue;
    }
    if (!field.startsWith(':')) continue;
    const [, , , oid] = field.split(' ');
    const file = fields[++i];
    const renamedFile = renamedFiles.get(file);
    // A rename removes the old path without withdrawing the article.
    if (renamedFile && /^0+$/.test(oid)) continue;
    if (date && commit && /\.mdx?$/.test(file) && /^[a-f0-9]{40,64}$/.test(oid)) {
      revisions.push({ file: renamedFile ?? file, oid, date, commit });
    }
  }
  return revisions;
}

/** One bounded batch of immutable Git blobs, with no shell interpolation. */
function readBlobs(directory: string, oids: string[]): Map<string, string> {
  const output = execFileSync('git', ['cat-file', '--batch'], {
    cwd: directory, input: oids.join('\n') + '\n', maxBuffer: 64 * 1024 * 1024,
  });
  const blobs = new Map<string, string>();
  let offset = 0;
  for (const oid of oids) {
    const end = output.indexOf(10, offset);
    if (end < 0) throw new Error('Incomplete article history.');
    const [actual, kind, length] = output.toString('utf8', offset, end).split(' ');
    const size = Number(length);
    if (actual !== oid || kind !== 'blob' || !Number.isSafeInteger(size) || size < 0 || output[end + 1 + size] !== 10) {
      throw new Error('Invalid article history blob.');
    }
    blobs.set(oid, output.toString('utf8', end + 1, end + 1 + size));
    offset = end + size + 2;
  }
  return blobs;
}

/** Derive reader-facing publication versions only from committed public
 * articles. The medical review fingerprint defines substantive changes. */
export function buildArticlePublicationData(directory: string, history = publicArticleHistory(directory), repository = directory) {
  const result: Record<string, ArticlePublication> = Object.create(null);
  const versions: Record<string, PublishedVersion[]> = Object.create(null);
  const state = new Map<string, { publication: ArticlePublication; fingerprint: string }>();
  // Ignore historical files that are absent from the current checkout.
  const present = new Set(history.map(entry => entry.file).filter(file => fs.existsSync(path.join(directory, file))));
  const revisions = history.filter(entry => present.has(entry.file));
  for (let start = 0; start < revisions.length; start += 100) {
    const batch = revisions.slice(start, start + 100);
    const oids = [...new Set(batch.map(entry => entry.oid).filter(oid => !/^0+$/.test(oid)))];
    const blobs = oids.length ? readBlobs(repository, oids) : new Map<string, string>();
    for (const { file, oid, date: timestamp, commit } of batch) {
      const date = timestamp.slice(0, 10);
      const text = blobs.get(oid);
      if (text === undefined) { delete result[file]; continue; }
      const { data, content } = parseHistoricalArticleDocument(text);
      if (data.review_status !== 'published') { delete result[file]; continue; }
      const fingerprint = articleRevisionFingerprint(content, data);
      const prior = state.get(file);
      const autonomous = data.ai_assistance === 'ai_generated' && !(Array.isArray(data.authors) && data.authors.length);
      const publication = !prior ? { version: autonomous ? 0 : 1, first_published: date, last_modified: date }
        : prior.publication.version === 0 && autonomous ? prior.publication
        : prior.fingerprint === fingerprint ? prior.publication
        : { ...prior.publication, version: prior.publication.version + 1, last_modified: date };
      if (!prior || publication.version !== prior.publication.version) {
        (versions[file] ??= []).push({ version: publication.version, date, oid, commit });
      }
      state.set(file, { publication, fingerprint });
      result[file] = publication;
    }
  }
  // Never label uncommitted substantive content as an already published version.
  for (const file of Object.keys(result)) {
    const { data, content } = parseArticleDocument(fs.readFileSync(path.join(directory, file), 'utf8'));
    if (data.review_status !== 'published' || articleRevisionFingerprint(content, data) !== state.get(file)?.fingerprint) delete result[file];
  }
  for (const file of Object.keys(versions)) {
    if (!Object.hasOwn(result, file)) delete versions[file];
  }
  return { publications: result, versions };
}

export function buildArticlePublicationIndex(directory: string, history = publicArticleHistory(directory), repository = directory): Record<string, ArticlePublication> {
  return buildArticlePublicationData(directory, history, repository).publications;
}
