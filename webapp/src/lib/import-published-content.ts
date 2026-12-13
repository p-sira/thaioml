import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { parseArticleDocument } from './article-document';
import { validateCitationDocument } from './citations';
import { articleSlug, mediaInventory, mediaIdPattern, mediaSlugPattern, maxImageBytes, publicMediaFile, validateArticleMedia } from './article-media';
import { verifiedImage } from './image-bytes';
import { terminologyLinks } from './terminology';
import { assertArticlePath } from './editorial-review';
import { publishedArticleDirectory, publishedMediaDirectory } from './article-publication-index';

const outputArticleDirectory = 'webapp/content/docs/articles';
const outputMediaDirectory = 'webapp/public/media';
const outputPath = (file: string) => file.startsWith(publishedArticleDirectory + '/')
  ? outputArticleDirectory + file.slice(publishedArticleDirectory.length)
  : outputMediaDirectory + file.slice(publishedMediaDirectory.length);

const maxArticleBytes = 1024 * 1024;

function git(repository: string, args: string[], maxBuffer = 16 * 1024 * 1024) {
  return execFileSync('git', args, { cwd: repository, maxBuffer });
}

interface Entry { file: string; oid: string; size: number }

/** Inspect Git objects, never check out untrusted files, symlinks or workflows. */
function entries(repository: string, revision: string): Entry[] {
  const records = git(repository, ['ls-tree', '-r', '-l', '-z', '--full-tree', revision, '--', publishedArticleDirectory, publishedMediaDirectory])
    .toString('utf8').split('\0').filter(Boolean);
  return records.map(record => {
    const match = /^100644 blob ([a-f0-9]{40})\s+(\d+)\t([^\r\n]+)$/.exec(record);
    if (!match) throw new Error('Published content must contain only regular non-executable files.');
    const [, oid, rawSize, file] = match;
    const size = Number(rawSize);
    if (file.startsWith(publishedArticleDirectory + '/')) {
      assertArticlePath(file, 'articles');
      if (size > maxArticleBytes) throw new Error('Published article exceeds 1 MiB.');
    } else {
      const parts = file.slice(publishedMediaDirectory.length + 1).split('/');
      if (!file.startsWith(publishedMediaDirectory + '/') || parts.length !== 2 ||
          !mediaSlugPattern.test(parts[0]) || !mediaIdPattern.test(parts[1]) ||
          publicMediaFile(parts[0], parts[1]) !== file || size > maxImageBytes) {
        throw new Error('Invalid published image path or size.');
      }
    }
    return { file, oid, size };
  });
}

function readBlob(repository: string, entry: Entry) {
  const bytes = git(repository, ['cat-file', 'blob', entry.oid], entry.size + 1024);
  if (bytes.length !== entry.size) throw new Error('Incomplete published content blob.');
  return bytes;
}

/** Import a pinned HEAD from the private repository into a clean build checkout.
 * Only validated article files and their referenced raster images reach the build. */
export function importPublishedContent(repository: string, applicationRoot: string) {
  const revision = git(repository, ['rev-parse', '--verify', 'HEAD^{commit}']).toString('utf8').trim();
  if (!/^[a-f0-9]{40}$/.test(revision)) throw new Error('Invalid published content revision.');
  // Fail closed during the one-time cutover rather than silently deploying an
  // empty library from the old directory layout or an unrelated repository.
  const manifest = git(repository, ['ls-tree', revision, '--', 'index/manifest.json']).toString('utf8').trim();
  if (!/^100644 blob [a-f0-9]{40}\tindex\/manifest\.json$/.test(manifest)) {
    throw new Error('The content repository has not been migrated to the flat layout.');
  }
  const files = entries(repository, revision);
  const images = new Map(files.filter(entry => entry.file.startsWith(publishedMediaDirectory + '/')).map(entry => [entry.file, entry]));
  const articles = new Map<string, Buffer>();
  const expectedImages = new Set<string>();
  const decoder = new TextDecoder('utf-8', { fatal: true });
  for (const entry of files.filter(entry => entry.file.startsWith(publishedArticleDirectory + '/'))) {
    const bytes = readBlob(repository, entry);
    const raw = decoder.decode(bytes);
    const { data, content } = parseArticleDocument(raw);
    if (data.review_status !== 'published' || typeof data.title !== 'string' || !data.title.trim()) {
      throw new Error('The published article directory contains an invalid or unpublished article.');
    }
    validateCitationDocument(raw);
    terminologyLinks(data.snomed_links);
    const slug = articleSlug(entry.file);
    const inventory = mediaInventory(data.media_inventory);
    const ids = validateArticleMedia(content, slug, inventory);
    if (ids.length !== Object.keys(inventory).length || ids.some(id => inventory[id] !== 'retained')) {
      throw new Error('Published image inventory does not match the article.');
    }
    for (const id of ids) {
      const file = publicMediaFile(slug, id);
      const image = images.get(file);
      if (!image) throw new Error('Published image is missing.');
      verifiedImage(readBlob(repository, image), id);
      expectedImages.add(file);
    }
    articles.set(entry.file, bytes);
  }
  if (expectedImages.size !== images.size) throw new Error('Unreferenced published images are not allowed.');

  // Check that the output paths are ordinary directories before replacing generated content.
  // The application checkout is trusted; no paths are taken from the content repository
  // except the exact validated names above.
  for (const directory of [outputArticleDirectory, outputMediaDirectory]) {
    let current = applicationRoot;
    for (const part of directory.split('/')) {
      current = path.join(current, part);
      const stat = fs.lstatSync(current, { throwIfNoEntry: false });
      if (stat && !stat.isDirectory()) throw new Error('Published content output must be a directory.');
    }
  }
  for (const directory of [outputArticleDirectory, outputMediaDirectory]) {
    const target = path.join(applicationRoot, directory);
    fs.rmSync(target, { recursive: true, force: true });
    fs.mkdirSync(target, { recursive: true });
  }
  for (const [file, bytes] of articles) fs.writeFileSync(path.join(applicationRoot, outputPath(file)), bytes);
  for (const file of expectedImages) {
    const target = path.join(applicationRoot, outputPath(file));
    fs.mkdirSync(path.dirname(target), { recursive: true });
    fs.writeFileSync(target, readBlob(repository, images.get(file)!));
  }
  return { revision, articles: articles.size, images: expectedImages.size };
}
