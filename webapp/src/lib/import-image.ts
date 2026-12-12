import { acceptedImageTypes, maxImageBytes } from './article-media';

/** Browser-only: no server-side fetching of untrusted URLs. */
export async function importImageUrl(value: string): Promise<File> {
  let url: URL;
  try { url = new URL(value.trim()); } catch { throw new Error('Enter a direct HTTPS image URL.'); }
  if (url.protocol !== 'https:' || url.username || url.password || url.port ||
      !url.hostname.includes('.') || /^\d+\.\d+\.\d+\.\d+$/.test(url.hostname) ||
      /(?:^|\.)(localhost|local|internal|test|invalid|onion)$/.test(url.hostname) ||
      url.hostname.startsWith('[') || url.href.length > 4096) throw new Error('Enter a public HTTPS image URL without credentials.');
  let response: Response;
  try {
    response = await fetch(url.href, { mode: 'cors', credentials: 'omit', referrerPolicy: 'no-referrer', signal: AbortSignal.timeout(30_000) });
  } catch {
    throw new Error('The source does not allow browser downloads. Save the image locally and attach it, or keep the external link.');
  }
  if (!response.ok || !response.body) throw new Error('Image download failed. Download the file manually or keep the link.');
  const type = (response.headers.get('content-type') ?? '').split(';')[0].trim();
  if (!acceptedImageTypes.includes(type) && type !== 'application/octet-stream' && type !== '') {
    await response.body.cancel();
    throw new Error('Use a direct PNG, JPEG, WebP or GIF image URL.');
  }
  const reader = response.body.getReader();
  const chunks: Uint8Array[] = [];
  let size = 0;
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      size += value.byteLength;
      if (size > maxImageBytes) {
        await reader.cancel();
        throw new Error('Image attachments must be at most 5 MB.');
      }
      chunks.push(value);
    }
  } finally { reader.releaseLock(); }
  return new File(chunks as BlobPart[], 'imported-image', { type: acceptedImageTypes.includes(type) ? type : '' });
}
