import { readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { createClerkClient } from '@clerk/backend';
import { loadEnvConfig } from '@next/env';
import matter from 'gray-matter';
import { readArticleFrontmatter } from '../src/lib/article-frontmatter';
import { parseHistoricalArticleDocument } from '../src/lib/article-document';
import { editorialUserId } from '../src/lib/editorial-access';
import { articleRevisionFingerprint } from '../src/lib/editorial-review';

const single = ['active_author', 'assigned_editor'];
const multiple = ['assigned_student_reviewers', 'assigned_reviewers', 'authors', 'editors', 'student_reviewers', 'reviewers'];

function references(value: unknown): string[] {
  if (value == null || value === '') return [];
  const list = typeof value === 'string' ? value.split(',').map(item => item.trim()) : value;
  if (!Array.isArray(list) || list.some(item => typeof item !== 'string' || !/^[A-Za-z0-9_.-]+$/.test(item))) {
    throw new Error('Invalid contributor reference in frontmatter.');
  }
  return list;
}

async function main() {
  const directories = process.argv.slice(2);
  if (!directories.length) throw new Error('Provide at least one article directory.');
  loadEnvConfig(process.cwd());
  const secretKey = process.env.CLERK_SECRET_KEY;
  if (!secretKey) throw new Error('CLERK_SECRET_KEY is required.');
  const clerk = createClerkClient({ secretKey });
  const documents = directories.flatMap(directory =>
    readdirSync(directory, { recursive: true, withFileTypes: true })
      .filter(entry => entry.isFile() && /\.mdx?$/.test(entry.name))
      .map(entry => {
        const file = resolve(entry.parentPath, entry.name);
        const raw = readFileSync(file, 'utf8');
        return { file, raw, parsed: readArticleFrontmatter(raw) };
      }),
  );
  const handles = new Set<string>();
  for (const { parsed: { data } } of documents) {
    const reviewRefs = (data.review_history ?? []).flatMap((record: { reviewer: string; recorded_by: string }) => [record.reviewer, record.recorded_by]);
    for (const value of [...single, ...multiple].flatMap(key => references(data[key])).concat(reviewRefs)) {
      if (!editorialUserId.test(value)) handles.add(value.toLowerCase());
    }
  }
  const accounts = new Map<string, { id: string; label: string }>();
  const usernames = [...handles];
  for (let offset = 0; offset < usernames.length; offset += 100) {
    const username = usernames.slice(offset, offset + 100);
    const { data } = await clerk.users.getUserList({ username, limit: username.length });
    for (const user of data) {
      if (user.username && editorialUserId.test(user.id)) {
        accounts.set(user.username.toLowerCase(), { id: user.id, label: [user.firstName, user.lastName].filter(Boolean).join(' ') || user.username });
      }
    }
  }
  const unresolved = usernames.filter(username => !accounts.has(username));
  if (unresolved.length) throw new Error(`Unresolved Clerk usernames: ${unresolved.join(', ')}`);

  const changes = [];
  for (const { file, raw, parsed: { data, content } } of documents) {
    const labels = { ...data.contributor_names };
    let changed = false;
    const resolveId = (value: string) => {
      if (editorialUserId.test(value)) return value;
      const account = accounts.get(value.toLowerCase());
      if (!account) throw new Error(`Unresolved contributor in ${file}`);
      labels[account.id] = account.label;
      changed = true;
      return account.id;
    };

    const historical = data.review_history?.length ? parseHistoricalArticleDocument(raw) : null;
    const oldAuthors = references(data.authors).map(value => editorialUserId.test(value) ? value : value.toLowerCase());
    for (const key of single) {
      const list = references(data[key]);
      if (list.length > 1) throw new Error(`Multiple users assigned to ${key} in ${file}`);
      if (list.length) data[key] = resolveId(list[0]);
    }
    for (const key of multiple) {
      if (data[key] != null) data[key] = [...new Set(references(data[key]).map(resolveId))];
    }
    if (historical) {
      const before = articleRevisionFingerprint(historical.content, historical.data, [...new Set(oldAuthors)]);
      const after = articleRevisionFingerprint(historical.content, { ...historical.data, authors: data.authors });
      data.review_history = data.review_history.map((record: { reviewer: string; recorded_by: string; revision: string }) => ({
        ...record,
        reviewer: resolveId(record.reviewer),
        recorded_by: resolveId(record.recorded_by),
        revision: record.revision === before ? after : record.revision,
      }));
    }
    if (!changed) continue;
    data.contributor_names = labels;
    const output = matter.stringify({ content }, data, { language: 'yaml' });
    if (readArticleFrontmatter(output).content !== content) throw new Error(`Article body changed in ${file}`);
    changes.push({ file, output });
  }
  for (const { file, output } of changes) writeFileSync(file, output);
  console.log(`Migrated ${changes.length} of ${documents.length} articles across ${accounts.size} Clerk accounts.`);
}

main().catch(error => {
  console.error(error instanceof Error ? error.message : 'Contributor migration failed.');
  process.exitCode = 1;
});
