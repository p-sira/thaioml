/** @jest-environment node */
import { mkdtempSync, mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { planRelease } from '../scripts/library-release.mjs';

it('invalidates changed sources, publication revisions, previews and newly resolved concepts', () => {
  const cwd = process.cwd();
  const directory = mkdtempSync(join(tmpdir(), 'library-release-'));
  try {
    process.chdir(directory);
    mkdirSync('content/docs/articles', { recursive: true });
    mkdirSync('cache/articles', { recursive: true });
    const catalog = ['probe', 'unchanged', 'source', 'version', 'preview', 'term', 'target'].map(name => {
      const path = 'articles/' + name + '.md';
      writeFileSync('content/docs/' + path, name);
      writeFileSync('cache/articles/' + name + '.jsonl', '{}');
      return { path, data: { title: name } };
    });
    const concept = { id: '123', label: 'Term', references: [{ url: '/articles/term' }] };
    const initial = planRelease('cache', catalog, {}, { 123: concept });
    for (const entry of Object.values(initial.articles)) entry.links = {};
    initial.articles['/articles/preview'].links['/articles/target'] = initial.previews['/articles/target'];
    writeFileSync('cache/manifest.json', JSON.stringify(initial));
    expect(planRelease('cache', catalog, {}, { 123: concept }).reuse).toHaveLength(6);

    writeFileSync('content/docs/articles/source.md', 'changed');
    catalog.pop();
    const next = planRelease('cache', catalog, { 'version.md': { version: 2 } }, {
      123: { ...concept, article: '/articles/source' },
    });
    expect(next.probe).toBe('/articles/probe');
    expect(next.reuse).toEqual(['/articles/unchanged']);
    expect(next.articles).not.toHaveProperty('/articles/target');
  } finally {
    process.chdir(cwd);
    rmSync(directory, { recursive: true });
  }
});
