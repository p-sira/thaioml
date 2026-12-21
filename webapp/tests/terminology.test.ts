/** @jest-environment node */
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { buildTerminologyIndex } from '@/lib/terminology-index';
import { defaultMatchCase, mergeTerminologySuggestions, terminologyLinks, terminologyMatcher } from '@/lib/terminology';
import { explicitSnomedLinks } from '@/lib/explicit-snomed-links';
import { stringifyArticleDocument } from '@/lib/article-document';
import { defaultLibraryRedirects, parseLibraryRedirects } from '@/lib/library-redirects';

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
    article('articles/legacy.md', stringifyArticleDocument('Missing and [Manual](snomed://789).', { id: '123', title: 'Legacy', snomed_links: { Missing: { target: '456 | Missing concept', matchCase: false } } }));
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

  it('routes legacy concept links to the shared article only after publication', () => {
    article('articles/branches.md', '---\nsnomed_id: "244261004"\ntitle: Abdominal visceral artery\n---\nBranches');
    article('articles/source.md', '---\ntitle: Source\n---\n[Visceral branches](snomed:244261004)');
    const aorta = '---\nsnomed_id: "7832008"\ntitle: Abdominal aorta\n---\nAorta';
    article('editorial/aorta.md', aorta);
    expect(buildTerminologyIndex(dir)['244261004'].article).toBe('/articles/branches');
    article('articles/aorta.md', aorta);
    expect(buildTerminologyIndex(dir)['244261004']).toEqual({
      id: '244261004',
      label: 'Abdominal visceral artery',
      article: '/articles/aorta',
      references: [{ url: '/articles/source', title: 'Source' }],
    });
  });

  it('preserves the built-in redirects and supports a shared article section', () => {
    expect(defaultLibraryRedirects.articles).toEqual(expect.arrayContaining([
      { from: 'menstrual-bleeding-patterns', to: 'finding-of-pattern-of-menstrual-cycle-248968007' },
      { from: 'abdominal-visceral-artery-244261004', to: 'abdominal-aorta-7832008' },
    ]));
    article('articles/source.md', '---\ntitle: Source\n---\n[Ascending colon](snomed:9040008)');
    article('articles/colon.md', '---\nsnomed_id: "71854001"\ntitle: Colon\n---\n## Ascending colon\n');
    const rules = parseLibraryRedirects({ articles: [], concepts: [{ from: '9040008', to: '71854001#ascending-colon' }] });
    expect(buildTerminologyIndex(dir, rules)['9040008']).toMatchObject({
      label: 'Ascending colon', article: '/articles/colon#ascending-colon',
    });
  });

  it('rejects unsafe article targets, redirect chains, loops, and duplicate sources', () => {
    for (const articles of [
      [{ from: 'a', to: '//example.com' }],
      [{ from: 'a', to: '../studio' }],
      [{ from: 'a', to: 'a#section' }],
      [{ from: 'a', to: 'b' }, { from: 'b', to: 'c' }],
      [{ from: 'a', to: 'b' }, { from: 'a', to: 'c' }],
    ]) {
      expect(() => parseLibraryRedirects({ articles, concepts: [] })).toThrow();
    }
  });

  it('rejects duplicate concept destinations and invalid mappings', () => {
    article('articles/a.md', '---\nid: "123"\n---\nA');
    article('articles/b.md', '---\nsnomed_id: "123"\n---\nB');
    expect(() => buildTerminologyIndex(dir)).toThrow('Duplicate concept');
    for (const value of [null, [], 'bad', { term: 'javascript:alert(1)' }, { term: 123 }, { term: { target: '123', matchCase: 'false' } }, { term: { target: '123', matchCase: false }, Term: '456' }]) {
      expect(() => terminologyLinks(value)).toThrow();
    }
  });
});

it('defaults ordinary terms to ignoring case and protects abbreviation-like forms', () => {
  for (const term of ['diabetes mellitus', 'Diabetes mellitus', 'hypertension']) expect(defaultMatchCase(term)).toBe(false);
  for (const term of ['MS', 'US', 'HbA1c', 'pH', 'eGFR', 'mg', 'HIV infection']) expect(defaultMatchCase(term)).toBe(true);
});

it('merges suggestions without broadening existing mappings or conflicting capitalization variants', () => {
  expect(mergeTerminologySuggestions({ Old: '1', drug: { target: '2', matchCase: false } }, {
    old: '3', DRUG: '4', Hypertension: '5', hypertension: '5', Alpha: '6', alpha: '7', MS: '8', ms: '9',
  })).toEqual({ Old: '1', old: '3', drug: { target: '2', matchCase: false }, Hypertension: { target: '5', matchCase: false }, Alpha: '6', alpha: '7', MS: '8', ms: '9' });
  const special = mergeTerminologySuggestions(undefined, JSON.parse('{"__proto__":"123"}'));
  expect(Object.getPrototypeOf(special)).toBeNull();
  expect(special['__proto__']).toEqual({ target: '123', matchCase: false });
});

it('preserves matched text and mapping keys and picks the longest eligible phrase across case scopes', () => {
  const match = terminologyMatcher({
    'heart failure': { target: '1', matchCase: false }, Heart: '2', 'Heart failure syndrome': '3', MS: '4',
    'failure syndrome': { target: '5', matchCase: false }, 'syndrome treatment': '6',
  }, undefined)!;
  expect([...match('Heart failure syndrome, HEART FAILURE, heart failures, Heart, MS, ms.')].map(({ phrase, key, id }) => [phrase, key, id])).toEqual([
    ['Heart failure syndrome', 'Heart failure syndrome', '3'], ['HEART FAILURE', 'heart failure', '1'], ['Heart', 'Heart', '2'], ['MS', 'MS', '4'],
  ]);
  expect([...match('Heart failure syndrome treatment')].map(({ id }) => id)).toEqual(['3']);
});
