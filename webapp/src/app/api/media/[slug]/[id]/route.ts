import { readArticleMedia, readHistoricalArticleMedia } from '@/lib/studio-github';
import { mediaIdPattern, mediaSlugPattern, mediaPath } from '@/lib/article-media';
import { publishedMediaRedirect } from '@/lib/published-media-redirect';

export const dynamic = 'force-dynamic';

export async function GET(request: Request, { params }: { params: Promise<{ slug: string; id: string }> }) {
  const { slug, id } = await params;
  const unavailable = () => new Response(null, { status: 404, headers: { 'Cache-Control': 'private, no-store' } });
  if (!mediaSlugPattern.test(slug) || !mediaIdPattern.test(id)) return unavailable();
  const search = new URL(request.url).searchParams;
  const redirect = publishedMediaRedirect(mediaPath(slug, id), search);
  if (redirect) return redirect;
  const revisions = search.getAll('revision');
  if (revisions.length > 1) return unavailable();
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
