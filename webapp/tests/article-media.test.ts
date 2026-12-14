/** @jest-environment node */
import { mkdtempSync, mkdirSync, writeFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import matter from 'gray-matter';
import { mediaPath, mediaInventory, removeUnusedMedia, publicationMedia, publicMediaPath, validateArticleMedia, articleImagePath, parseArticleImagePath, imageDisplaySizes } from '@/lib/article-media';
import { inspectImage, verifiedImage, attachmentImage } from '@/lib/image-bytes';
import { buildPublishedMediaIndex } from '@/lib/published-media';

const slug = 'bacteria';
const png = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+aX1sAAAAASUVORK5CYII=', 'base64');
const id = inspectImage(png).id;
const other = 'b'.repeat(64) + '.png';
const src = mediaPath(slug, id);
const body = `- ![Microscopy](${src} "Original schematic; Creator: Author; Source: Original work; License: CC BY-NC 4.0")`;
describe('Article media ownership and publication', () => {
  it('preserves ordinary figure links without registering or downloading them', () => {
    const link = '[Microscopy](https://commons.wikimedia.org/wiki/File:Example.jpg)';
    expect(validateArticleMedia(link, slug, {})).toEqual([]);
  });
  it('requires owned immutable images and attribution', () => {
    expect(validateArticleMedia(body, slug, { [id]: 'available' })).toEqual([id]);
    expect(() => validateArticleMedia(body, slug, {})).toThrow('missing');
    expect(() => validateArticleMedia(body, 'other', { [id]: 'available' })).toThrow('original article');
    expect(() => validateArticleMedia(`![Alt](${src})`, slug, { [id]: 'available' })).toThrow('caption');
    expect(() => validateArticleMedia('![Alt](https://example.org/image.png)', slug, {})).toThrow('Import images');
    expect(() => validateArticleMedia('<img src="https://example.org/image.png">', slug, {})).toThrow('raw HTML');
    expect(() => mediaInventory({ [id]: 'invented' })).toThrow('Invalid');
  });
  it('protects used images and requires cleanup of unused private uploads', () => {
    expect(() => removeUnusedMedia(body, slug, { [id]: 'available' }, id)).toThrow('Remove the image');
    expect(removeUnusedMedia('', slug, { [id]: 'available' }, id)).toEqual({});
    expect(removeUnusedMedia('', slug, { [id]: 'retained' }, id)).toEqual({});
    expect(publicationMedia(body, slug, { [id]: 'available', [other]: 'retained' })).toEqual({ [id]: 'retained' });
    expect(() => publicationMedia(body, slug, { [id]: 'available', [other]: 'available' })).toThrow('unused uploads');
  });
  it('validates display presets without changing asset identity or ownership', () => {
    const inventory = { [id]: 'available' } as const;
    const sized = imageDisplaySizes.map(size => {
      const path = articleImagePath(src, size);
      expect(parseArticleImagePath(path)).toEqual({ slug, id, path: src, size });
      return body.replace(src, path);
    }).join('\n');
    expect(articleImagePath(src + '#size=large', 'medium')).toBe(src);
    expect(validateArticleMedia(sized, slug, inventory)).toEqual([id]);
    expect(publicationMedia(sized, slug, inventory)).toEqual({ [id]: 'retained' });
    expect(() => removeUnusedMedia(sized, slug, inventory, id)).toThrow('Remove the image');
    for (const suffix of ['#size=huge', '#size=small#size=large', '?size=small']) {
      expect(() => validateArticleMedia(body.replace(src, src + suffix), slug, inventory)).toThrow('Import images');
    }
  });
  it('requires explicit caption and license for every new or revised figure and preserves existing attributions', () => {
    const inventory = { [id]: 'available' } as const;
    const legacy = `![Microscopy](${src} "Original schematic. Author; source; CC BY-NC 4.0.")`;
    expect(validateArticleMedia(body, slug, inventory, '')).toEqual([id]);
    expect(validateArticleMedia(legacy.replace(src, src + '#size=large'), slug, inventory, legacy)).toEqual([id]);
    expect(() => validateArticleMedia(legacy, slug, inventory, '')).toThrow('explicit license');
    expect(() => publicationMedia(legacy.replace('Original schematic', 'Revised schematic'), slug, inventory, legacy)).toThrow('explicit license');
    for (const title of ['Caption only', 'Caption; Creator: Author; Source: Source; License: unknown', 'Caption; Creator: Author; Source: Source; License: ', 'Caption; Creator: Author; Source: Source; License: Other documented permission', ' ; Creator: Author; Source: Source; License: CC BY 4.0']) {
      expect(() => validateArticleMedia(`![Microscopy](${src} "${title}")`, slug, inventory, '')).toThrow('caption');
    }
  });
  it('validates file signatures, type and immutable content IDs, excluding active formats', async () => {
    expect(inspectImage(png)).toMatchObject({ id, type: 'image/png' });
    expect(() => verifiedImage(png, other)).toThrow('do not match');
    expect(() => inspectImage(Buffer.from('<svg onload="alert(1)"/>'))).toThrow('valid PNG');
    const form = new FormData();
    form.set('file', new File([png], 'misnamed.jpg', { type: 'image/jpeg' }));
    await expect(attachmentImage(form)).rejects.toThrow('MIME');
    form.set('file', new File([png], 'image.png', { type: 'image/png' }));
    await expect(attachmentImage(form)).resolves.toMatchObject({ id, type: 'image/png' });
    form.set('url', 'https://example.org/image.png');
    await expect(attachmentImage(form)).rejects.toThrow('Attach one image');
  });
  it('builds public delivery allowlist only for referenced, reserved images with verified static bytes', () => {
    const dir = mkdtempSync(path.join(tmpdir(), 'thaioml-media-'));
    try {
      const publicDir = path.join(dir, 'public');
      const file = path.join(publicDir, publicMediaPath(slug, id));
      mkdirSync(path.dirname(file), { recursive: true });
      writeFileSync(file, png);
      writeFileSync(path.join(dir, slug + '.md'), matter.stringify(body.replace(src, articleImagePath(src, 'large')), { review_status: 'published', media_inventory: { [id]: 'retained', [other]: 'retained' } }));
      writeFileSync(path.join(dir, 'draft.md'), matter.stringify(`![Alt](${mediaPath('draft', other)} "Caption")`, { review_status: 'drafting', media_inventory: { [other]: 'available' } }));
      expect(buildPublishedMediaIndex(dir, publicDir)).toEqual([src]);
      writeFileSync(file, Buffer.from('invalid'));
      expect(() => buildPublishedMediaIndex(dir, publicDir)).toThrow('valid PNG');
      writeFileSync(path.join(dir, slug + '.md'), matter.stringify(body, { review_status: 'published', media_inventory: { [id]: 'available' } }));
      expect(() => buildPublishedMediaIndex(dir, publicDir)).toThrow('not reserved');
    } finally { rmSync(dir, { recursive: true, force: true }); }
  });
});
