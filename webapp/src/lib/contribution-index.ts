import fs from 'node:fs';
import path from 'node:path';
import { readArticleFrontmatter } from './article-frontmatter';
import { getArticleCredits } from './article-credits';
import { ARTICLE_PAGE_SIZE } from './article-pagination';
import { contributionFilename, type Contribution } from './contributions';
import { publicArticleHistory } from './article-publication-index';
import { publicContributorId } from './public-contributor-identity';

/** Latest public revision dates, collected in one build-time Git history walk. */
export function articleRevisionDates(articleDirectory: string, history = publicArticleHistory(articleDirectory)): Map<string, number> {
  const dates = new Map<string, number>();
  for (const { file, date } of history) {
    dates.set(file, Date.parse(date));
  }
  return dates;
}

function reviewDate(history: unknown, userId: string, kind: string): number {
  if (!Array.isArray(history)) return 0;
  let latest = 0;
  for (const record of history) {
    if (!record || typeof record.reviewer !== 'string' || record.reviewer !== userId ||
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
      const { data } = readArticleFrontmatter(fs.readFileSync(file, 'utf8'));
      if (data.review_status !== 'published' || typeof data.title !== 'string') continue;
      const relative = path.relative(articleDirectory, file).split(path.sep).join('/');
      const slug = relative.replace(/\.mdx?$/, '').replace(/(^|\/)index$/, '');
      if (!slug) continue;
      const url = `/articles/${slug.split('/').filter(Boolean).map(encodeURIComponent).join('/')}`;
      const credits = getArticleCredits(data);
      const revision = dates.get(relative) ?? 0;
      const roles = new Map<string, { roles: Set<string>; timestamp: number }>();
      for (const [role, ids] of [
        ['Author', credits.authors],
        ['Student reviewer', credits.student_reviewers],
        ['Reviewer', credits.reviewers],
        ['Editor', credits.editors],
      ] as const) {
        for (const creditedId of ids) {
          const userId = publicContributorId(creditedId);
          const existing = roles.get(userId) ?? { roles: new Set<string>(), timestamp: 0 };
          if ((role === 'Student reviewer' || role === 'Reviewer') && existing.roles.has('Author')) continue;
          existing.roles.add(role);
          const timestamp = role === 'Student reviewer' ? reviewDate(data.review_history, creditedId, 'student') || revision
            : role === 'Reviewer' ? reviewDate(data.review_history, creditedId, 'professional') || revision
              : revision;
          existing.timestamp = Math.max(existing.timestamp, timestamp);
          roles.set(userId, existing);
        }
      }
      for (const [userId, { roles: articleRoles, timestamp }] of roles) {
        const articles = index.get(userId) ?? [];
        articles.push({ url, title: data.title, roles: [...articleRoles], type: typeof data.type === 'string' ? data.type : undefined, timestamp });
        index.set(userId, articles);
      }
    }
  }
  collect(articleDirectory);
  for (const articles of index.values()) {
    articles.sort((a, b) => b.timestamp - a.timestamp || a.title.localeCompare(b.title, 'en') || a.url.localeCompare(b.url, 'en'));
  }
  return new Map([...index].map(([userId, articles]) => [userId, articles.map(({ url, title, roles, type }) => ({ url, title, roles, type }))]));
}

function writeJson(file: string, value: unknown) {
  const json = JSON.stringify(value);
  if (!fs.existsSync(file) || fs.readFileSync(file, 'utf8') !== json) fs.writeFileSync(file, json);
}

export function writeContributionAssets(index: Map<string, Contribution[]>, directory: string, manifest: string) {
  fs.mkdirSync(directory, { recursive: true });
  const expected = new Set<string>();
  const counts: Record<string, number> = Object.create(null);
  for (const userId of [...index.keys()].sort()) {
    const articles = index.get(userId)!;
    counts[userId] = articles.length;
    for (let offset = 0; offset < articles.length; offset += ARTICLE_PAGE_SIZE) {
      const file = contributionFilename(userId, offset / ARTICLE_PAGE_SIZE + 1);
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
