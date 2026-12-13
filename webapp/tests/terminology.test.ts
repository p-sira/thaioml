/** @jest-environment node */
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { buildTerminologyIndex } from '@/lib/terminology-index';
import { terminologyLinks } from '@/lib/terminology';
import { explicitSnomedLinks } from '@/lib/explicit-snomed-links';
import { stringifyArticleDocument } from '@/lib/article-document';

describe('Build-time terminology index', () => {
  let dir: string;
  beforeEach(() => { dir = fs.mkdtempSync(path.join(os.tmpdir(), 'thaioml-terms-')); });
  afterEach(() => fs.rmSync(dir, { recursive: true, force: true }));
  function article(name: string, body: string) {
    const file = path.join(dir, name);
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(file, body);
  }

  it('lists authored links by label and target without counting repeats or code', () => {
    expect(explicitSnomedLinks('## [**Drug**](snomed:123)\n\n[Drug](snomed://123), [Drug](snomed:456), [Alias][term], `[Code](snomed:999)`\n\n[term]: snomed:123')).toEqual([
      { id: '123', label: 'Drug' },
      { id: '456', label: 'Drug' },
      { id: '123', label: 'Alias' },
    ]);
  });

  it('indexes both ID formats, creates referenced stubs, and excludes editorial drafts', () => {
    article('articles/legacy.md', stringifyArticleDocument('Missing and [Manual](snomed://789).', { id: '123', title: 'Legacy', snomed_links: { Missing: '456 | Missing concept' } }));
    article('articles/current.md', '---\nsnomed_id: "321"\ntitle: Current\n---\nCurrent');
    article('editorial/draft.md', stringifyArticleDocument('Secret', { snomed_id: '456', snomed_links: { Secret: '999 | Secret' } }));
    article('guidelines/index.md', '---\ntitle: Guidelines\n---\n[Manual][term]\n\n[term]: snomed:789\n\n`[Code](snomed:999)`');
    const index = buildTerminologyIndex(dir);
    expect(index['123'].article).toBe('/articles/legacy');
    expect(index['321'].article).toBe('/articles/current');
    expect(index['456']).toEqual({ id: '456', label: 'Missing concept', references: [{ url: '/articles/legacy', title: 'Legacy' }] });
    expect(index['789'].references).toHaveLength(2);
    expect(index['999']).toBeUndefined();
  });

  it('resolves a stub to a subsequently published article without changing referring content', () => {
    article('articles/source.md', stringifyArticleDocument('Target', { title: 'Source', snomed_links: { Target: '456 | Target' } }));
    expect(buildTerminologyIndex(dir)['456'].article).toBeUndefined();
    article('articles/target.md', '---\ntitle: Target\nsnomed_id: "456"\n---\nTarget');
    expect(buildTerminologyIndex(dir)['456'].article).toBe('/articles/target');
  });

  it('rejects duplicate concept destinations and invalid mappings', () => {
    article('articles/a.md', '---\nid: "123"\n---\nA');
    article('articles/b.md', '---\nsnomed_id: "123"\n---\nB');
    expect(() => buildTerminologyIndex(dir)).toThrow('Duplicate concept');
    for (const value of [null, [], 'bad', { term: 'javascript:alert(1)' }, { term: 123 }]) {
      expect(() => terminologyLinks(value)).toThrow();
    }
  });
});
