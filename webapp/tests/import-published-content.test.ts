/** @jest-environment node */
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { importPublishedContent } from '@/lib/import-published-content';
import { stringifyArticleDocument } from '@/lib/article-document';
import { publicArticleHistory, buildArticlePublicationIndex } from '@/lib/article-publication-index';
import { inspectImage } from '@/lib/image-bytes';

let root: string;
let repository: string;
let app: string;
const image = inspectImage(Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+aX1sAAAAASUVORK5CYII=', 'base64'));
const article = (body = 'Teaching content.', extra: Record<string, unknown> = {}) =>
  stringifyArticleDocument(body, { title: 'Topic', review_status: 'published', ...extra });

function git(...args: string[]) {
  return execFileSync('git', args, { cwd: repository, encoding: 'utf8', env: {
    ...process.env, GIT_AUTHOR_NAME: 'Test', GIT_AUTHOR_EMAIL: 'test@example.com',
    GIT_COMMITTER_NAME: 'Test', GIT_COMMITTER_EMAIL: 'test@example.com',
    GIT_AUTHOR_DATE: '2026-12-13T01:00:00Z', GIT_COMMITTER_DATE: '2026-12-13T01:00:00Z',
  } }).trim();
}
function put(file: string, content: string | Buffer) {
  const target = path.join(repository, file);
  fs.mkdirSync(path.dirname(target), { recursive: true });
  fs.writeFileSync(target, content);
}
function commit() { git('add', '.'); git('commit', '-qm', 'Content snapshot'); }

beforeEach(() => {
  root = fs.mkdtempSync(path.join(os.tmpdir(), 'thaioml-import-'));
  repository = path.join(root, 'content');
  app = path.join(root, 'app');
  fs.mkdirSync(repository);
  fs.mkdirSync(app);
  git('init', '-b', 'editorial');
  put('index/manifest.json', '{}');
  put('editorial/private.md', article('Private draft', { review_status: 'drafting' }));
});
afterEach(() => fs.rmSync(root, { recursive: true, force: true }));

it('imports only published blobs and preserves publication history from a bare repository', () => {
  put('articles/topic.md', article(`![Figure](/api/media/topic/${image.id} "Figure; Creator: Author; Source: Original work; License: CC BY 4.0")`, { media_inventory: { [image.id]: 'retained' } }));
  put('media/articles/topic/' + image.id, image.bytes);
  put('.github/workflows/untrusted.yml', 'untrusted');
  put('webapp/src/evil.ts', 'untrusted');
  commit();
  const bare = path.join(root, 'bare.git');
  git('clone', '--bare', '.', bare);
  const result = importPublishedContent(bare, app);
  expect(result).toMatchObject({ articles: 1, images: 1 });
  expect(fs.existsSync(path.join(app, 'editorial'))).toBe(false);
  expect(fs.existsSync(path.join(app, '.github'))).toBe(false);
  expect(fs.existsSync(path.join(app, 'webapp/src/evil.ts'))).toBe(false);
  const directory = path.join(app, 'webapp/content/docs/articles');
  expect(fs.readFileSync(path.join(app, 'webapp/public/media/topic', image.id))).toEqual(image.bytes);
  expect(buildArticlePublicationIndex(directory, publicArticleHistory(directory, bare), bare)['topic.md']).toEqual({
    version: 1, first_published: '2026-12-13', last_modified: '2026-12-13',
  });
});

it.each([
  ['articles/topic.mdx', article()],
  ['articles/sub/topic.md', article()],
  ['articles/topic.md', article('Draft', { review_status: 'approved' })],
  ['articles/topic.md', '---javascript\n({ title: "Untrusted" })\n---\nBody'],
  ['media/articles/topic/invalid.svg', '<svg/>'],
  ['media/articles/topic/' + image.id, image.bytes],
])('rejects invalid published content at %s before modifying the application', (file, content) => {
  put(file, content);
  commit();
  expect(() => importPublishedContent(repository, app)).toThrow();
  expect(fs.readdirSync(app)).toEqual([]);
});

it.each(['symlink', 'executable'])('rejects %s article files', mode => {
  put('articles/topic.md', article());
  const file = path.join(repository, 'articles/topic.md');
  if (mode === 'symlink') {
    fs.unlinkSync(file);
    fs.symlinkSync('../editorial/private.md', file);
  } else fs.chmodSync(file, 0o755);
  commit();
  expect(() => importPublishedContent(repository, app)).toThrow('regular non-executable');
});

it('rejects a pre-migration repository rather than deploying an empty library', () => {
  fs.rmSync(path.join(repository, 'index'), { recursive: true });
  put('webapp/content/docs/editorial/old.md', article());
  commit();
  expect(() => importPublishedContent(repository, app)).toThrow('not been migrated');
});
