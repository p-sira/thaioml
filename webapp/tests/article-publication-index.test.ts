/** @jest-environment node */
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import matter from 'gray-matter';
import { buildArticlePublicationIndex, publicArticleHistory } from '@/lib/article-publication-index';
import { articleRevisionDates } from '@/lib/contribution-index';
import { parseHistoricalArticleDocument, stringifyArticleDocument } from '@/lib/article-document';

test('uses main merge dates and counts only substantive published revisions', () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'thaioml-publication-'));
  const directory = path.join(root, 'articles');
  function git(args: string[], date = '2026-01-01T12:00:00Z') {
    return execFileSync('git', args, { cwd: root, encoding: 'utf8', env: {
      ...process.env, GIT_AUTHOR_DATE: date, GIT_COMMITTER_DATE: date,
      GIT_AUTHOR_NAME: 'Test', GIT_AUTHOR_EMAIL: 'test@example.com',
      GIT_COMMITTER_NAME: 'Test', GIT_COMMITTER_EMAIL: 'test@example.com',
    } });
  }
  function commit(body: string, metadata: Record<string, unknown>, date: string) {
    fs.writeFileSync(path.join(directory, 'topic.md'), matter.stringify(body, { title: 'Topic', review_status: 'published', authors: ['user_author'], ...metadata }));
    git(['add', 'articles/topic.md']);
    git(['commit', '-m', 'Article change'], date);
  }
  try {
    git(['init', '-b', 'main']);
    fs.mkdirSync(directory);
    commit('Original', { review_status: 'drafting' }, '2026-01-01T12:00:00Z');
    git(['checkout', '-b', 'publish/topic']);
    commit('# Topic\n\nOriginal', { ai_assistance: 'ChatGPT: draft synthesis; human review pending.', references: [{ id: 'a', text: 'Source' }] }, '2026-01-02T12:00:00Z');
    git(['checkout', 'main']);
    expect(buildArticlePublicationIndex(directory)).toEqual({});
    git(['merge', '--no-ff', 'publish/topic', '-m', 'Publish'], '2026-01-03T12:00:00Z');
    // A migration of the evidence storage is not a new publication version.
    const article = path.join(directory, 'topic.md');
    const old = parseHistoricalArticleDocument(fs.readFileSync(article, 'utf8'));
    fs.writeFileSync(article, stringifyArticleDocument('Original', { ...old.data, ai_assistance: 'ai_drafted', editors: ['user_editor'] }));
    git(['add', 'articles/topic.md']);
    git(['commit', '-m', 'Migrate evidence and update editor credit'], '2026-01-04T12:00:00Z');
    expect(buildArticlePublicationIndex(directory)['topic.md']).toEqual({ version: 1, first_published: '2026-01-03', last_modified: '2026-01-03' });
    // A change to the file's terminal newline must not count as republication.
    fs.appendFileSync(article, '\n');
    git(['add', 'articles/topic.md']);
    git(['commit', '-m', 'Add trailing blank line'], '2026-01-04T13:00:00Z');
    expect(buildArticlePublicationIndex(directory)['topic.md']).toEqual({ version: 1, first_published: '2026-01-03', last_modified: '2026-01-03' });
    git(['checkout', '-b', 'publish/revision']);
    fs.writeFileSync(article, stringifyArticleDocument('Updated clinical content', { ...old.data, editors: ['user_editor'] }));
    git(['add', 'articles/topic.md']);
    git(['commit', '-m', 'Revise'], '2026-01-05T12:00:00Z');
    git(['checkout', 'main']);
    git(['merge', '--no-ff', 'publish/revision', '-m', 'Publish revision'], '2026-01-08T12:00:00Z');
    const history = publicArticleHistory(directory);
    expect(buildArticlePublicationIndex(directory, history)['topic.md']).toEqual({ version: 2, first_published: '2026-01-03', last_modified: '2026-01-08' });
    expect(articleRevisionDates(directory, history).get('topic.md')).toBe(Date.parse('2026-01-08T12:00:00Z'));
    fs.writeFileSync(path.join(directory, 'topic.md'), matter.stringify('Uncommitted content', { title: 'Topic', review_status: 'published', authors: ['user_author'] }));
    expect(buildArticlePublicationIndex(directory)).toEqual({});
    const autonomousArticle = path.join(directory, 'autonomous.md');
    const autonomous = { title: 'Autonomous topic', review_status: 'published', ai_assistance: 'ai_generated' };
    fs.writeFileSync(autonomousArticle, stringifyArticleDocument('AI draft', autonomous));
    git(['add', 'articles/autonomous.md']);
    git(['commit', '-m', 'Publish autonomous release'], '2026-01-09T12:00:00Z');
    expect(buildArticlePublicationIndex(directory)['autonomous.md']).toEqual({ version: 0, first_published: '2026-01-09', last_modified: '2026-01-09' });
    fs.writeFileSync(autonomousArticle, stringifyArticleDocument('AI draft', { ...autonomous, authors: ['user_author'] }));
    git(['add', 'articles/autonomous.md']);
    git(['commit', '-m', 'Publish human-authored release'], '2026-01-10T12:00:00Z');
    expect(buildArticlePublicationIndex(directory)['autonomous.md']).toEqual({ version: 1, first_published: '2026-01-09', last_modified: '2026-01-10' });
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});
