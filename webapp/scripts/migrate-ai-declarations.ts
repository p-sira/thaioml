import assert from 'node:assert/strict';
import { readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { readArticleFrontmatter } from '../src/lib/article-frontmatter';
import { aiAssistanceDeclaration, isAiAssistance, normalizeAiAssistance } from '../src/lib/ai-assistance';
import { articleRevisionFingerprint, legacyArticleRevisionFingerprint, preDeclarationRevisionFingerprints } from '../src/lib/editorial-review';
import { parseHistoricalArticleDocument } from '../src/lib/article-document';
import { articleReviewHistory } from '../src/lib/editorial';

const directory = process.argv[2];
if (!directory || process.argv.slice(3).some(arg => arg !== '--write')) {
  throw new Error('Usage: migrate-ai-declarations <editorial-checkout> [--write]');
}
const root = resolve(directory);
const changes: { file: string; original: string; next: string }[] = [];
const counts: Record<string, Record<string, number>> = {};
for (const folder of ['editorial', 'articles']) {
  counts[folder] = {};
  for (const entry of readdirSync(join(root, folder), { withFileTypes: true })) {
    if (!entry.isFile() || !/\.mdx?$/.test(entry.name)) continue;
    const file = join(root, folder, entry.name);
    const original = readFileSync(file, 'utf8');
    const before = readArticleFrontmatter(original);
    const declaration = aiAssistanceDeclaration(before.data);
    counts[folder][declaration] = (counts[folder][declaration] ?? 0) + 1;
    if (isAiAssistance(before.data.ai_assistance) && !Object.hasOwn(before.data, 'ai_assisted')) continue;
    const header = /^(?:\uFEFF)?---[ \t]*\r?\n[\s\S]*?^---[ \t]*(?:\r?\n|$)/m.exec(original);
    assert(header?.index === 0, `${file}: missing frontmatter`);
    const eol = header[0].includes('\r\n') ? '\r\n' : '\n';
    const nextHeader = header[0].replace(/^ai_assist(?:ance|ed):[^\r\n]*(?:\r?\n[ \t]+[^\r\n]*)*\r?\n/gm, '')
      .replace(/^---[ \t]*\r?\n?$/gm, (line, offset) => offset === 0 ? line : `ai_assistance: ${declaration}${eol}${line}`);
    const next = nextHeader + original.slice(header[0].length);
    const after = readArticleFrontmatter(next);
    assert.deepStrictEqual(after.data, normalizeAiAssistance(before.data), `${file}: unexpected metadata change`);
    assert.equal(after.content, before.content, `${file}: article body changed`);
    const previousDocument = parseHistoricalArticleDocument(original);
    const nextDocument = parseHistoricalArticleDocument(next);
    const revision = articleRevisionFingerprint(nextDocument.content, nextDocument.data);
    assert.equal(revision, articleRevisionFingerprint(previousDocument.content, previousDocument.data), `${file}: medical content changed`);
    const legacyHashes = preDeclarationRevisionFingerprints(previousDocument.content, previousDocument.data);
    for (const record of articleReviewHistory(previousDocument.data.review_history)) {
      if (legacyHashes.includes(record.revision)) {
        assert(record.revision === revision || record.revision === legacyArticleRevisionFingerprint(nextDocument.content, nextDocument.data),
          `${file}: existing review requires explicit fingerprint migration`);
      }
    }
    changes.push({ file, original, next });
  }
}
// Check all input files before writing any of them.
if (process.argv.includes('--write')) {
  for (const { file, original } of changes) assert.equal(readFileSync(file, 'utf8'), original, `${file}: changed during migration`);
  for (const { file, next } of changes) writeFileSync(file, next);
}
console.log(JSON.stringify({ counts, changed: changes.length, written: process.argv.includes('--write') }));
