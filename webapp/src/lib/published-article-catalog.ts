import fs from 'node:fs';
import path from 'node:path';
import { readArticleFrontmatter } from './article-frontmatter';
import { articleBodyWordCount } from './article-word-count';
import { authorContributionAssessment } from './author-contribution';
import type { EditorialArticle } from './editorial';
import { dashboardMetadata, draftFilename } from './editorial-index';

type PublishedArticle = EditorialArticle & { data: { bodyWordCount: number; authorContributionWeight?: number } };

/** Only public, revisable Markdown articles enter the static dashboard catalog. */
export function buildPublishedArticleCatalog(directory: string): PublishedArticle[] {
  if (!fs.existsSync(directory)) return [];
  const articles: PublishedArticle[] = [];
  for (const entry of fs.readdirSync(directory, { withFileTypes: true })) {
    if (!entry.isFile() || !draftFilename.test(entry.name)) continue;
    const { data, content } = readArticleFrontmatter(fs.readFileSync(path.join(directory, entry.name), 'utf8'));
    if (data.review_status !== 'published' || typeof data.title !== 'string') continue;
    const summary = dashboardMetadata(data);
    delete summary.active_author;
    delete summary.assigned_editor;
    delete summary.assigned_reviewers;
    delete summary.assigned_student_reviewers;
    const credit = data.author_contribution === undefined ? {} : {
      authorContributionWeight: authorContributionAssessment.safeParse(data.author_contribution).data?.weight ?? 0,
    };
    articles.push({ path: `articles/${entry.name}`, data: { ...summary, ...credit, bodyWordCount: articleBodyWordCount(content, data.title) } });
  }
  return articles.sort((a, b) => (a.data.title ?? '').localeCompare(b.data.title ?? '') || a.path.localeCompare(b.path));
}
