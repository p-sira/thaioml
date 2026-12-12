import fs from 'node:fs';
import path from 'node:path';
import { parseArticleDocument } from './article-document';
import { mediaInventory, mediaPath, publicMediaPath, referencedMedia } from './article-media';
import { verifiedImage } from './image-bytes';

/** Build only from public, published articles; never from editorial drafts. */
export function buildPublishedMediaIndex(directory: string, publicDirectory: string): string[] {
  if (!fs.existsSync(directory)) return [];
  const urls = new Set<string>();
  for (const entry of fs.readdirSync(directory, { withFileTypes: true })) {
    if (!entry.isFile() || !/^[A-Za-z0-9][A-Za-z0-9_-]*\.md$/.test(entry.name)) continue;
    const slug = entry.name.slice(0, -3);
    const { data, content } = parseArticleDocument(fs.readFileSync(path.join(directory, entry.name), 'utf8'));
    if (data.review_status !== 'published') continue;
    const inventory = mediaInventory(data.media_inventory);
    for (const id of referencedMedia(content, slug, false)) {
      if (inventory[id] !== 'retained') throw new Error(`Published media is not reserved: ${entry.name} / ${id}`);
      const file = path.join(publicDirectory, publicMediaPath(slug, id));
      verifiedImage(fs.readFileSync(file), id);
      urls.add(mediaPath(slug, id));
    }
  }
  return [...urls].sort();
}
