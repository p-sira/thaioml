import type { Metadata } from 'next';
import type { ArticlePublication } from './article-publication';
import { createHash } from 'node:crypto';

const siteOrigin = 'https://thaioml.org';
const siteName = 'ThaiOML';
const siteTitle = 'ThaiOML - Open Medical Library of Thailand';
const siteDescription = 'Open-access medical education for medical students, with concise, interconnected articles in the Open Medical Library of Thailand.';
const image = {
  url: new URL('/social-preview.png', siteOrigin),
  width: 1200,
  height: 630,
  alt: 'ThaiOML — Open Medical Library of Thailand',
  type: 'image/png',
};

type ArticleCardData = { title: string; abstract?: string };

export function articleCardText(data: ArticleCardData) {
  return {
    title: data.title.trim().replace(/\s+/g, ' '),
    abstract: data.abstract?.trim().replace(/\s+/g, ' ') || '',
  };
}

/** The same content-derived path is used by the generator and metadata. */
export function articleSocialImagePath(path: string, data: ArticleCardData) {
  const slug = /^\/articles\/([A-Za-z0-9][A-Za-z0-9_-]*)\/?$/.exec(path)?.[1];
  if (!slug) return undefined;
  // Bump the design version when the card template or logo changes.
  const digest = createHash('sha256').update(JSON.stringify(['v1', articleCardText(data)])).digest('hex').slice(0, 16);
  return `/social-preview/${slug}-${digest}.png`;
}

function socialMetadata({ title, description, path, article = false, publication, imagePath }: {
  title: string;
  description: string;
  path: string;
  article?: boolean;
  publication?: ArticlePublication;
  imagePath?: string;
}): Metadata {
  const url = new URL(path, siteOrigin);
  const previewImage = imagePath ? { ...image, url: new URL(imagePath, siteOrigin), alt: `${title} — ThaiOML` } : image;
  const shared = { title, description, images: [previewImage] };
  return {
    title,
    description,
    alternates: { canonical: url },
    openGraph: {
      ...shared,
      url,
      siteName,
      ...(article ? {
        type: 'article' as const,
        ...(publication && {
          publishedTime: publication.first_published,
          modifiedTime: publication.last_modified,
        }),
      } : { type: 'website' as const }),
    },
    twitter: { ...shared, card: 'summary_large_image' },
  };
}

export const homeMetadata = socialMetadata({ title: siteTitle, description: siteDescription, path: '/' });

export function articleSocialMetadata(data: { title: string; abstract?: string; description?: string }, path: string, publication?: ArticlePublication): Metadata {
  const description = [data.abstract, data.description].find(value => value?.trim())?.trim().replace(/\s+/g, ' ')
    || `Read ${data.title} in the Open Medical Library of Thailand.`;
  return socialMetadata({ title: data.title, description, path, article: true, publication, imagePath: articleSocialImagePath(path, data) });
}

/** Accept only the fields already displayed on the public profile. */
export function profileSocialMetadata({ userId, name, bio, imageUrl, total }: {
  userId: string;
  name: string;
  bio: string;
  imageUrl?: string;
  total: number;
}): Metadata {
  const title = `${name} | ThaiOML`;
  const summary = bio.trim().replace(/\s+/g, ' ');
  const contributions = total > 0 ? `Contributed to ${total} published ${total === 1 ? 'article' : 'articles'} on ThaiOML.` : 'Public profile on ThaiOML.';
  const description = `${contributions}${summary ? ` ${summary}` : ''}`;
  const url = new URL(`/user/${encodeURIComponent(userId)}`, siteOrigin);
  let photo: URL | undefined;
  try {
    const candidate = new URL(imageUrl ?? '');
    if (candidate.protocol === 'https:' && !candidate.username && !candidate.password) photo = candidate;
  } catch { /* No usable public photo; use the branded card. */ }
  const images = photo ? [{ url: photo, alt: name }] : [image];
  const shared = { title, description, images };
  return {
    title,
    description,
    alternates: { canonical: url },
    openGraph: { ...shared, url, siteName, type: 'profile' },
    twitter: { ...shared, card: photo ? 'summary' : 'summary_large_image' },
  };
}
