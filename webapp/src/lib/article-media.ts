import { ArticleInputError } from './article-input-error';
import MarkdownIt from 'markdown-it';
import { legacyImageLicense, parseImageAttribution } from './image-attribution';

export const mediaIdPattern = /^[a-f0-9]{64}\.(png|jpg|webp|gif)$/;
export const mediaSlugPattern = /^[A-Za-z0-9][A-Za-z0-9_-]*$/;
export const maxImageBytes = 5 * 1024 * 1024;
export const acceptedImageTypes = ['image/png', 'image/jpeg', 'image/webp', 'image/gif'];
export const imageDisplaySizes = ['small', 'medium', 'large', 'full'] as const;
export type ImageDisplaySize = typeof imageDisplaySizes[number];
export const defaultImageDisplaySize: ImageDisplaySize = 'medium';
export const imageDisplaySizeLabels: Record<ImageDisplaySize, string> = {
  small: 'Small (240 px)', medium: 'Medium (400 px)', large: 'Large (640 px)', full: 'Full width',
};
export function isImageDisplaySize(value: unknown): value is ImageDisplaySize {
  return imageDisplaySizes.some(size => size === value);
}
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
/** A Markdown image can have a display preset; storage and delivery use the bare path. */
export function parseArticleImagePath(src: string) {
  const [path, fragment, ...extra] = src.split('#');
  const media = parseMediaPath(path);
  const size = fragment === undefined ? defaultImageDisplaySize : fragment.startsWith('size=') ? fragment.slice(5) : undefined;
  return media && !extra.length && isImageDisplaySize(size) ? { ...media, path, size } : null;
}
export function articleImagePath(src: string, size: ImageDisplaySize) {
  const media = parseArticleImagePath(src);
  if (!media || !isImageDisplaySize(size)) throw new ArticleInputError('Invalid image display size or path.');
  return size === defaultImageDisplaySize ? media.path : `${media.path}#size=${size}`;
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
type MarkdownToken = ReturnType<typeof markdown.parse>[number];
function walkMarkdown(body: string, visit: (token: MarkdownToken) => void) {
  function walk(tokens: MarkdownToken[]) {
    for (const token of tokens) {
      visit(token);
      if (token.children) walk(token.children);
    }
  }
  walk(markdown.parse(body, {}));
}
/** Use actual image nodes, not links, code samples, or arbitrary occurrences of IDs. */
export function referencedMedia(body: string, slug: string, strict = true, previousBody?: string): string[] {
  const ids = new Set<string>();
  const legacyTitles = new Set<string>();
  if (strict && previousBody !== undefined) walkMarkdown(previousBody, token => {
    if (token.type !== 'image') return;
    const media = parseArticleImagePath(token.attrGet('src') || '');
    const title = token.attrGet('title') || '';
    if (media?.slug === slug && legacyImageLicense(title)) legacyTitles.add(`${media.id}\0${title}`);
  });
  walkMarkdown(body, token => {
      if (strict && ['html_inline', 'html_block'].includes(token.type) && /<(?:img|picture|svg|video|audio|iframe|object|embed|source)\b/i.test(token.content)) {
        throw new ArticleInputError('Use Studio image insertion instead of raw HTML media.');
      }
      if (token.type === 'image') {
        const src = token.attrGet('src') || '';
        const media = parseArticleImagePath(src);
        if (!media) {
          if (strict || src.includes('/api/media/')) throw new ArticleInputError('Import images through Studio before embedding them.');
        } else {
          if (media.slug !== slug) throw new ArticleInputError('Images belong to their original article. Import a separate copy for this article.');
          const title = token.attrGet('title') || '';
          if (strict && (!token.content.trim() || !title.trim())) throw new ArticleInputError('Images require alternative text and a caption with attribution.');
          if (strict && !parseImageAttribution(title) && !(legacyImageLicense(title) && (previousBody === undefined || legacyTitles.has(`${media.id}\0${title}`)))) {
            throw new ArticleInputError('Images require a caption, creator, source and explicit license or documented permission. Use Studio to complete the attribution.');
          }
          ids.add(media.id);
        }
      }
  });
  return [...ids];
}
export function validateArticleMedia(body: string, slug: string, inventory: MediaInventory, previousBody?: string) {
  const ids = referencedMedia(body, slug, true, previousBody);
  for (const id of ids) {
    if (!['available', 'retained'].includes(inventory[id])) throw new ArticleInputError('An image is missing or was removed from storage. Import it again.');
  }
  return ids;
}
export function publicationMedia(body: string, slug: string, inventory: MediaInventory, previousBody?: string): MediaInventory {
  const ids = validateArticleMedia(body, slug, inventory, previousBody);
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
