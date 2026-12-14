import assert from 'node:assert/strict';
import { readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { readArticleFrontmatter } from '../src/lib/article-frontmatter';
import { parseHistoricalArticleDocument } from '../src/lib/article-document';
import { articleRevisionFingerprint } from '../src/lib/editorial-review';
import { stripArticleTitle } from '../src/lib/article-title';

const args = process.argv.slice(2);
const directories = args.filter(arg => arg !== '--write');
if (!directories.length || directories.some(arg => arg.startsWith('--'))) {
  throw new Error('Usage: migrate-article-titles <article-directory> [...] [--write]');
}
const changes: { file: string; original: string; next: string }[] = [];
let scanned = 0;
function scan(dir: string) {
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const file = join(dir, entry.name);
    if (entry.isDirectory()) { scan(file); continue; }
    if (!entry.isFile() || !/\.mdx?$/.test(entry.name)) continue;
    scanned++;
    const original = readFileSync(file, 'utf8');
    const { data, content } = readArticleFrontmatter(original);
    const stripped = stripArticleTitle(content, data.title);
    if (stripped === content) continue;
    assert(original.endsWith(content), `${file}: cannot locate raw body`);
    const next = original.slice(0, original.length - content.length) + stripped;
    const before = parseHistoricalArticleDocument(original);
    const after = parseHistoricalArticleDocument(next);
    assert.deepEqual(after.data, before.data, `${file}: metadata changed`);
    assert.equal(after.content, stripArticleTitle(before.content, before.data.title), `${file}: teaching content changed`);
    assert.equal(articleRevisionFingerprint(after.content, after.data), articleRevisionFingerprint(before.content, before.data), `${file}: review fingerprint changed`);
    changes.push({ file, original, next });
  }
}
for (const directory of directories) scan(resolve(directory));
let written = 0;
const conflicts: string[] = [];
if (args.includes('--write')) {
  for (const { file, original, next } of changes) {
    if (readFileSync(file, 'utf8') !== original) { conflicts.push(file); continue; }
    writeFileSync(file, next);
    written++;
  }
}
console.log(JSON.stringify({ scanned, redundantTitles: changes.length, written, conflicts }));
if (conflicts.length) process.exitCode = 1;
