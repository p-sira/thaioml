/** @jest-environment node */
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { buildArticlePublicationData, publicArticleHistory } from '@/lib/article-publication-index';
import { stringifyArticleDocument } from '@/lib/article-document';
import { gitBlobSha } from '@/lib/git-blob';

test('retains only substantive published blob versions with the exact footer numbering and dates', () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'thaioml-versions-'));
  const directory = path.join(root, 'articles');
  const article = path.join(directory, 'topic.md');
  function git(args: string[], date = '2026-01-01T12:00:00Z') {
    return execFileSync('git', args, { cwd: root, encoding: 'utf8', env: {
      ...process.env, GIT_AUTHOR_DATE: date, GIT_COMMITTER_DATE: date,
      GIT_AUTHOR_NAME: 'Test', GIT_AUTHOR_EMAIL: 'test@example.com',
      GIT_COMMITTER_NAME: 'Test', GIT_COMMITTER_EMAIL: 'test@example.com',
    } });
  }
  function commit(body: string, data: Record<string, unknown>, date: string) {
    const content = stringifyArticleDocument(body, { title: 'Topic', review_status: 'published', ...data });
    fs.writeFileSync(article, content);
    git(['add', 'articles/topic.md']);
    git(['commit', '-m', 'Article change'], date);
    return gitBlobSha(Buffer.from(content));
  }
  try {
    git(['init', '-b', 'main']);
    fs.mkdirSync(directory);
    commit('Private draft', { review_status: 'drafting' }, '2026-01-01T12:00:00Z');
    git(['checkout', '-b', 'publish']);
    const first = commit('Original teaching', {}, '2026-01-02T12:00:00Z');
    git(['checkout', 'main']);
    git(['merge', '--no-ff', 'publish', '-m', 'Publish'], '2026-01-03T12:00:00Z');
    const firstCommit = git(['rev-parse', 'HEAD']).trim();
    commit('Original teaching', { editors: ['user_editor'] }, '2026-01-04T12:00:00Z');
    const second = commit('Updated teaching', { editors: ['user_editor'] }, '2026-01-05T12:00:00Z');
    const secondCommit = git(['rev-parse', 'HEAD']).trim();
    const history = publicArticleHistory(directory);
    const { publications, versions } = buildArticlePublicationData(directory, history);
    expect(publications['topic.md']).toEqual({ version: 2, first_published: '2026-01-03', last_modified: '2026-01-05' });
    expect(versions['topic.md']).toEqual([
      { version: 1, date: '2026-01-03', oid: first, commit: firstCommit },
      { version: 2, date: '2026-01-05', oid: second, commit: secondCommit },
    ]);
    fs.writeFileSync(article, stringifyArticleDocument('Undeployed teaching', { title: 'Topic', review_status: 'published' }));
    expect(buildArticlePublicationData(directory, history)).toEqual({ publications: {}, versions: {} });
    fs.unlinkSync(article);
    expect(buildArticlePublicationData(directory, history)).toEqual({ publications: {}, versions: {} });
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});
