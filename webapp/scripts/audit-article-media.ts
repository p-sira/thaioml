import { execFileSync } from 'node:child_process';
import { lstatSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import {
  articleSlug, maxImageBytes, mediaInventory, privateMediaFile, publicMediaFile, referencedMedia,
} from '../src/lib/article-media';
import { verifiedImage } from '../src/lib/image-bytes';
import { auditEditorialCheckout } from './audit-editorial-checkout';

const [checkout, option, ...extra] = process.argv.slice(2);
if (!checkout || (option !== undefined && option !== '--dimensions') || extra.length) {
  throw new Error('Usage: audit-article-media <editorial-checkout> [--dimensions]');
}
if (option) execFileSync('identify', ['-version']);

function dimensions(bytes: Buffer, id: string) {
  const extension = id.split('.')[1];
  const output = execFileSync('identify', ['-ping', '-format', '%w %h', `${extension}:-[0]`], {
    input: bytes, encoding: 'utf8', timeout: 5_000, stdio: ['pipe', 'pipe', 'pipe'],
  });
  const [width, height] = output.trim().split(/\s+/).map(Number);
  if (!Number.isSafeInteger(width) || !Number.isSafeInteger(height) || width < 1 || height < 1) {
    throw new Error('Could not read image dimensions.');
  }
  return { width, height, lowResolution: width < 1000 || width * height < 700_000 || Math.min(width, height) < 450 };
}

let assetErrors = 0;
const report = auditEditorialCheckout(checkout, (root, file, { content, data }) => {
  const slug = articleSlug(file);
  const published = file.startsWith('articles/');
  const inventory = mediaInventory(data.media_inventory);
  return referencedMedia(content, slug, false).map(id => {
    try {
      const state = inventory[id];
      if (!state || (published && state !== 'retained')) throw new Error('Invalid or missing media inventory entry.');
      const privatePath = privateMediaFile(slug, id);
      const publicPath = publicMediaFile(slug, id);
      const expected = published ? [publicPath] : state === 'retained' ? [privatePath, publicPath] : [privatePath];
      for (const asset of expected) {
        const path = join(root, asset);
        const stat = lstatSync(path, { throwIfNoEntry: false });
        if (!stat) continue;
        if (!stat.isFile() || stat.size > maxImageBytes) throw new Error(`Invalid image file at ${asset}.`);
        const { bytes, type } = verifiedImage(readFileSync(path), id);
        return { id, asset, bytes: bytes.length, type, ...(option ? dimensions(bytes, id) : {}) };
      }
      throw new Error(`Image file is missing from ${expected.join(' or ')}.`);
    } catch (error) {
      assetErrors++;
      return { id, error: error instanceof Error ? error.message : String(error) };
    }
  });
});
console.log(JSON.stringify({ ...report, assetErrors }, null, 2));
if (report.errors.length || assetErrors) process.exitCode = 1;
