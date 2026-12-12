/** @jest-environment node */
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import matter from 'gray-matter';
import { buildContributionIndex, writeContributionAssets } from '@/lib/contribution-index';
import { contributionFilename } from '@/lib/contributions';
import { paginationPageNumbers } from '@/lib/article-pagination';

describe('Public contribution index', () => {
  let root: string;
  let articles: string;
  let assets: string;
  let manifest: string;
  beforeEach(() => {
    root = fs.mkdtempSync(path.join(os.tmpdir(), 'thaioml-contributions-'));
    articles = path.join(root, 'articles');
    assets = path.join(root, 'public');
    manifest = path.join(root, '.source', 'contributions.json');
    fs.mkdirSync(articles);
  });
  afterEach(() => fs.rmSync(root, { recursive: true, force: true }));

  function article(name: string, data: Record<string, unknown>) {
    fs.writeFileSync(path.join(articles, name), matter.stringify('Body', { title: name, review_status: 'published', ...data }));
  }
  const timestamp = (date: string) => Date.parse(date);

  it('includes completed public credits once per article and sorts by the contributor-specific review date or revision fallback', () => {
    article('a.md', { authors: ['user_AbC'], editors: ['user_AbC'], reviewers: ['user_AbC'] });
    article('b.md', { reviewers: ['user_AbC'], review_history: [
      { reviewer: 'user_AbC', kind: 'professional', reviewed_at: '2026-10-05T00:00:00Z' },
      { reviewer: 'user_other', kind: 'professional', reviewed_at: '2026-12-05T00:00:00Z' },
    ] });
    article('c.md', { student_reviewers: ['user_AbC'], review_history: [{ reviewer: 'user_AbC', kind: 'student', reviewed_at: '2026-11-01T00:00:00Z' }] });
    article('d.md', { editors: ['user_AbC'], review_status: 'drafting' });
    article('e.md', { active_author: 'user_AbC', assigned_reviewers: ['user_AbC'] });
    article('f.md', { authors: ['user_AbC'] });
    const index = buildContributionIndex(articles, new Map([
      ['a.md', timestamp('2026-11-05')],
      ['b.md', timestamp('2026-12-05')],
      ['c.md', timestamp('2026-12-05')],
    ]));
    expect(index.get('user_AbC')).toEqual([
      { url: '/articles/a', title: 'a.md', roles: ['Author', 'Editor'] },
      { url: '/articles/c', title: 'c.md', roles: ['Student reviewer'] },
      { url: '/articles/b', title: 'b.md', roles: ['Reviewer'] },
      { url: '/articles/f', title: 'f.md', roles: ['Author'] },
    ]);
  });

  it('generates exactly 100 static pages for 1,000 articles and removes obsolete shards', () => {
    const entries = Array.from({ length: 1000 }, (_, i) => ({ url: `/articles/${i}`, title: `Article ${i}`, roles: ['Author'] }));
    writeContributionAssets(new Map([['user_AbC', entries]]), assets, manifest);
    expect(JSON.parse(fs.readFileSync(manifest, 'utf8'))).toEqual({ user_AbC: 1000 });
    expect(fs.readdirSync(assets)).toHaveLength(100);
    expect(JSON.parse(fs.readFileSync(path.join(assets, contributionFilename('user_AbC', 1)), 'utf8'))).toEqual(entries.slice(0, 10));
    expect(JSON.parse(fs.readFileSync(path.join(assets, contributionFilename('user_AbC', 100)), 'utf8'))).toEqual(entries.slice(990));
    writeContributionAssets(new Map([['user_AbC', entries.slice(0, 11)]]), assets, manifest);
    expect(fs.readdirSync(assets)).toHaveLength(2);
    expect(JSON.parse(fs.readFileSync(path.join(assets, contributionFilename('user_AbC', 2)), 'utf8'))).toEqual(entries.slice(10, 11));
    writeContributionAssets(new Map(), assets, manifest);
    expect(fs.readdirSync(assets)).toHaveLength(0);
  });

  it('keeps page buttons bounded for long lists', () => {
    expect(paginationPageNumbers(1, 100)).toEqual([1, 2, 'end-gap', 100]);
    expect(paginationPageNumbers(50, 100)).toEqual([1, 'start-gap', 49, 50, 51, 'end-gap', 100]);
    expect(paginationPageNumbers(100, 100)).toEqual([1, 'start-gap', 99, 100]);
    expect(paginationPageNumbers(2, 4)).toEqual([1, 2, 3, 4]);
  });
});
