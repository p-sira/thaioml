import { readArticleMedia, readHistoricalArticleMedia } from '@/lib/studio-github';
import { mediaIdPattern, mediaSlugPattern, mediaPath, publicMediaPath } from '@/lib/article-media';
import publishedMedia from '../../../../../../.source/media.json';

const published = new Set<string>(publishedMedia);
export const dynamic = 'force-dynamic';

export async function GET(request: Request, { params }: { params: Promise<{ slug: string; id: string }> }) {
  const { slug, id } = await params;
  const unavailable = () => new Response(null, { status: 404, headers: { 'Cache-Control': 'private, no-store' } });
  if (!mediaSlugPattern.test(slug) || !mediaIdPattern.test(id)) return unavailable();
  const revisions = new URL(request.url).searchParams.getAll('revision');
  if (revisions.length > 1) return unavailable();
  if (!revisions.length && published.has(mediaPath(slug, id))) {
    return new Response(null, { status: 302, headers: { Location: publicMediaPath(slug, id), 'Cache-Control': 'public, max-age=3600' } });
  }
  try {
    const image = revisions.length ? await readHistoricalArticleMedia(slug, id, revisions[0]) : await readArticleMedia(slug, id);
    if (!image) return unavailable();
    return new Response(new Uint8Array(image.bytes), {
      headers: { 'Content-Type': image.type, 'X-Content-Type-Options': 'nosniff', 'Cache-Control': 'private, no-store', 'Content-Security-Policy': "default-src 'none'; sandbox" },
    });
  } catch {
    return unavailable();
  }
}
