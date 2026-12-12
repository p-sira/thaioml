import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import matter from 'gray-matter';
import { getArticleCredits } from './article-credits';
import { ARTICLE_PAGE_SIZE } from './article-pagination';
import { contributionFilename, type Contribution } from './contributions';

/** Latest public revision dates, collected in one build-time Git history walk. */
export function articleRevisionDates(articleDirectory: string): Map<string, number> {
  const dates = new Map<string, number>();
  if (!fs.existsSync(articleDirectory)) return dates;
  const history = execFileSync('git', ['log', '--first-parent', '--diff-merges=first-parent', '--format=%x00%cI', '--name-only', '--relative', '--', '.'], {
    cwd: articleDirectory, encoding: 'utf8', maxBuffer: 64 * 1024 * 1024,
  });
  for (const commit of history.split('\0')) {
    const [date, ...files] = commit.split('\n');
    const timestamp = Date.parse(date);
    if (!Number.isFinite(timestamp)) continue;
    for (const file of files) if (file && !dates.has(file)) dates.set(file, timestamp);
  }
  return dates;
}

function reviewDate(history: unknown, username: string, kind: string): number {
  if (!Array.isArray(history)) return 0;
  let latest = 0;
  for (const record of history) {
    if (!record || typeof record.reviewer !== 'string' || record.reviewer.toLowerCase() !== username ||
      record.kind !== kind || typeof record.reviewed_at !== 'string') continue;
    const date = Date.parse(record.reviewed_at);
    if (Number.isFinite(date)) latest = Math.max(latest, date);
  }
  return latest;
}

/** Build-only metadata derived from published library articles. */
export function buildContributionIndex(articleDirectory: string, dates = articleRevisionDates(articleDirectory)): Map<string, Contribution[]> {
  const index = new Map<string, (Contribution & { timestamp: number })[]>();
  if (!fs.existsSync(articleDirectory)) return index;

  function collect(directory: string) {
    for (const entry of fs.readdirSync(directory, { withFileTypes: true })) {
      const file = path.join(directory, entry.name);
      if (entry.isDirectory()) {
        collect(file);
        continue;
      }
      if (!entry.isFile() || !/\.mdx?$/.test(entry.name)) continue;
      const { data } = matter(fs.readFileSync(file, 'utf8'));
      if (data.review_status !== 'published' || typeof data.title !== 'string') continue;
      const relative = path.relative(articleDirectory, file).split(path.sep).join('/');
      const slug = relative.replace(/\.mdx?$/, '').replace(/(^|\/)index$/, '');
      if (!slug) continue;
      const url = `/articles/${slug.split('/').filter(Boolean).map(encodeURIComponent).join('/')}`;
      const credits = getArticleCredits(data);
      const roles = new Map<string, string[]>();
      for (const [role, names] of [
        ['Author', credits.authors],
        ['Student reviewer', credits.student_reviewers],
        ['Reviewer', credits.reviewers],
        ['Editor', credits.editors],
      ] as const) {
        for (const name of names) {
          const username = name.toLowerCase();
          const existing = roles.get(username) ?? [];
          existing.push(role);
          roles.set(username, existing);
        }
      }
      for (const [username, articleRoles] of roles) {
        const articles = index.get(username) ?? [];
        const revision = dates.get(relative) ?? 0;
        const timestamp = Math.max(...articleRoles.map(role => {
          if (role === 'Student reviewer') return reviewDate(data.review_history, username, 'student') || revision;
          if (role === 'Reviewer') return reviewDate(data.review_history, username, 'professional') || revision;
          return revision;
        }));
        articles.push({ url, title: data.title, roles: articleRoles, type: typeof data.type === 'string' ? data.type : undefined, timestamp });
        index.set(username, articles);
      }
    }
  }
  collect(articleDirectory);
  for (const articles of index.values()) {
    articles.sort((a, b) => b.timestamp - a.timestamp || a.title.localeCompare(b.title, 'en') || a.url.localeCompare(b.url, 'en'));
  }
  return new Map([...index].map(([username, articles]) => [username, articles.map(({ url, title, roles, type }) => ({ url, title, roles, type }))]));
}

function writeJson(file: string, value: unknown) {
  const json = JSON.stringify(value);
  if (!fs.existsSync(file) || fs.readFileSync(file, 'utf8') !== json) fs.writeFileSync(file, json);
}

export function writeContributionAssets(index: Map<string, Contribution[]>, directory: string, manifest: string) {
  fs.mkdirSync(directory, { recursive: true });
  const expected = new Set<string>();
  const counts: Record<string, number> = Object.create(null);
  for (const username of [...index.keys()].sort()) {
    const articles = index.get(username)!;
    counts[username] = articles.length;
    for (let offset = 0; offset < articles.length; offset += ARTICLE_PAGE_SIZE) {
      const file = contributionFilename(username, offset / ARTICLE_PAGE_SIZE + 1);
      expected.add(file);
      writeJson(path.join(directory, file), articles.slice(offset, offset + ARTICLE_PAGE_SIZE));
    }
  }
  for (const entry of fs.readdirSync(directory, { withFileTypes: true })) {
    if (entry.isFile() && /^u-.*-\d+\.json$/.test(entry.name) && !expected.has(entry.name)) fs.unlinkSync(path.join(directory, entry.name));
  }
  fs.mkdirSync(path.dirname(manifest), { recursive: true });
  writeJson(manifest, counts);
}
