import { lstatSync, readFileSync, readdirSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { parseArticleDocument, type ArticleDocument } from '../src/lib/article-document';

export function auditEditorialCheckout<Result>(
  checkout: string,
  inspect: (root: string, file: string, article: ArticleDocument) => Result,
) {
  const root = resolve(process.env.INIT_CWD ?? process.cwd(), checkout);
  const files = ['editorial', 'articles'].flatMap(directory => {
    const path = join(root, directory);
    const stat = lstatSync(path, { throwIfNoEntry: false });
    if (!stat) return [];
    if (!stat.isDirectory()) throw new Error(`Expected a directory at ${path}.`);
    return readdirSync(path, { withFileTypes: true })
      .filter(entry => entry.isFile() && /^[A-Za-z0-9][A-Za-z0-9_-]*\.md$/.test(entry.name))
      .map(entry => `${directory}/${entry.name}`).sort();
  });
  if (files.length === 0) throw new Error('No articles found under editorial/ or articles/.');

  const results: { file: string; result: Result }[] = [];
  const errors: { file: string; error: string }[] = [];
  for (const file of files) {
    try {
      const article = parseArticleDocument(readFileSync(join(root, file), 'utf8'));
      results.push({ file, result: inspect(root, file, article) });
    } catch (error) {
      errors.push({ file, error: error instanceof Error ? error.message : String(error) });
    }
  }
  return { scanned: files.length, results, errors };
}
