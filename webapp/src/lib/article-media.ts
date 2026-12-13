import { ArticleInputError } from './article-input-error';
import MarkdownIt from 'markdown-it';

export const mediaIdPattern = /^[a-f0-9]{64}\.(png|jpg|webp|gif)$/;
export const mediaSlugPattern = /^[A-Za-z0-9][A-Za-z0-9_-]*$/;
export const maxImageBytes = 5 * 1024 * 1024;
export const acceptedImageTypes = ['image/png', 'image/jpeg', 'image/webp', 'image/gif'];
export type MediaState = 'available' | 'retained';
export type MediaInventory = Record<string, MediaState>;

export function mediaPath(slug: string, id: string) {
  if (!mediaSlugPattern.test(slug) || !mediaIdPattern.test(id)) throw new ArticleInputError('Invalid image identifier.');
  return `/api/media/${slug}/${id}`;
}
export function publicMediaPath(slug: string, id: string) {
  return mediaPath(slug, id).replace('/api/media/', '/media/');
}
export function privateMediaFile(slug: string, id: string) {
  return 'media/editorial/' + mediaPath(slug, id).slice('/api/media/'.length);
}
export function publicMediaFile(slug: string, id: string) {
  return 'media/articles/' + mediaPath(slug, id).slice('/api/media/'.length);
}
export function articleSlug(path: string) {
  const match = /^(?:editorial|articles)\/([A-Za-z0-9][A-Za-z0-9_-]*)\.md$/.exec(path);
  if (!match) throw new ArticleInputError('Invalid article path.');
  return match[1];
}
export function parseMediaPath(src: string) {
  const match = /^\/api\/media\/([^/]+)\/([^/]+)$/.exec(src);
  return match && mediaSlugPattern.test(match[1]) && mediaIdPattern.test(match[2])
    ? { slug: match[1], id: match[2] } : null;
}
export function mediaInventory(value: unknown): MediaInventory {
  if (value === undefined) return {};
  if (!value || typeof value !== 'object' || Array.isArray(value)) throw new ArticleInputError('Invalid media inventory.');
  const entries = Object.entries(value);
  if (entries.some(([id, state]) => !mediaIdPattern.test(id) || !['available', 'retained'].includes(String(state)) || typeof state !== 'string')) {
    throw new ArticleInputError('Invalid media inventory.');
  }
  return Object.fromEntries(entries) as MediaInventory;
}
const markdown = new MarkdownIt({ html: true });
/** Use actual image nodes, not links, code samples, or arbitrary occurrences of IDs. */
export function referencedMedia(body: string, slug: string, strict = true): string[] {
  const ids = new Set<string>();
  function visit(tokens: ReturnType<typeof markdown.parse>) {
    for (const token of tokens) {
      if (strict && ['html_inline', 'html_block'].includes(token.type) && /<(?:img|picture|svg|video|audio|iframe|object|embed|source)\b/i.test(token.content)) {
        throw new ArticleInputError('Use Studio image insertion instead of raw HTML media.');
      }
      if (token.type === 'image') {
        const src = token.attrGet('src') || '';
        const media = parseMediaPath(src);
        if (!media) {
          if (strict || src.includes('/api/media/')) throw new ArticleInputError('Import images through Studio before embedding them.');
        } else {
          if (media.slug !== slug) throw new ArticleInputError('Images belong to their original article. Import a separate copy for this article.');
          if (strict && (!token.content.trim() || !token.attrGet('title')?.trim())) throw new ArticleInputError('Images require alternative text and a caption with attribution.');
          ids.add(media.id);
        }
      }
      if (token.children) visit(token.children);
    }
  }
  visit(markdown.parse(body, {}));
  return [...ids];
}
export function validateArticleMedia(body: string, slug: string, inventory: MediaInventory) {
  const ids = referencedMedia(body, slug);
  for (const id of ids) {
    if (!['available', 'retained'].includes(inventory[id])) throw new ArticleInputError('An image is missing or was removed from storage. Import it again.');
  }
  return ids;
}
export function publicationMedia(body: string, slug: string, inventory: MediaInventory): MediaInventory {
  const ids = validateArticleMedia(body, slug, inventory);
  const referenced = new Set(ids);
  if (Object.entries(inventory).some(([id, state]) => state === 'available' && !referenced.has(id))) {
    throw new ArticleInputError('Remove unused uploads before publishing.');
  }
  return Object.fromEntries(ids.map(id => [id, 'retained']));
}
export function removeUnusedMedia(body: string, slug: string, inventory: MediaInventory, id: string): MediaInventory {
  if (!mediaIdPattern.test(id) || !inventory[id]) throw new ArticleInputError('Image is not registered in this draft.');
  if (referencedMedia(body, slug).includes(id)) throw new ArticleInputError('Remove the image from the article and save it before deleting from storage.');
  const next = { ...inventory };
  delete next[id];
  return next;
}
