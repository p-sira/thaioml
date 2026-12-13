import assert from 'node:assert/strict';
import { readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { articleContainerKeys, parseArticleDocument, parseHistoricalArticleDocument, stringifyArticleDocument } from '../src/lib/article-document';
import { validateCitationDocument } from '../src/lib/citations';
import { articleRevisionFingerprint } from '../src/lib/editorial-review';
import { terminologyLinks } from '../src/lib/terminology';
import { readArticleFrontmatter } from '../src/lib/article-frontmatter';

const directory = process.argv[2];
if (!directory || process.argv.slice(3).some(arg => arg !== '--write')) {
  throw new Error('Usage: migrate-article-containers <article-directory> [--write]');
}
const root = resolve(directory);
const changes: { file: string; next: string }[] = [];
let scanned = 0;
let references = 0;
let mappings = 0;

function scan(dir: string) {
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const file = join(dir, entry.name);
    if (entry.isDirectory()) { scan(file); continue; }
    if (!entry.isFile() || !/\.mdx?$/.test(entry.name)) continue;
    scanned++;
    const original = readFileSync(file, 'utf8');
    try {
      const before = parseHistoricalArticleDocument(original);
      const legacy = readArticleFrontmatter(original).data;
      const needsMigration = Object.values(articleContainerKeys).some(key => Object.hasOwn(legacy, key));
      const next = needsMigration ? stringifyArticleDocument(before.content, before.data) : original;
      const after = parseArticleDocument(next);
      assert.deepStrictEqual(after.data, before.data, 'Article metadata changed.');
      assert.equal(after.content.replace(/(?:\r?\n)+$/, ''), before.content.replace(/(?:\r?\n)+$/, ''), 'Teaching text changed.');
      assert.equal(articleRevisionFingerprint(after.content, after.data), articleRevisionFingerprint(before.content, before.data), 'Review fingerprint changed.');
      validateCitationDocument(next);
      mappings += Object.keys(terminologyLinks(after.data.snomed_links)).length;
      references += Array.isArray(after.data.references) ? after.data.references.length : 0;
      if (next !== original) changes.push({ file, next });
    } catch (error) {
      throw new Error(`${file}: ${error instanceof Error ? error.message : error}`, { cause: error });
    }
  }
}

scan(root);
// Validate the entire directory before modifying any file.
if (process.argv.includes('--write')) {
  for (const { file, next } of changes) writeFileSync(file, next);
}
console.log(JSON.stringify({ scanned, changed: changes.length, references, mappings, written: process.argv.includes('--write') }));
