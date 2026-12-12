import { createHash } from 'node:crypto';
import { maxImageBytes } from './article-media';

const formats = {
  png: 'image/png', jpg: 'image/jpeg', gif: 'image/gif', webp: 'image/webp',
} as const;

/** Store only raster media; SVG/HTML are active content on our own origin. */
export function inspectImage(bytes: Buffer) {
  if (!bytes.length || bytes.length > maxImageBytes) throw new Error('Image attachments must be at most 5 MB.');
  let extension: keyof typeof formats;
  if (bytes.length >= 24 && bytes.subarray(0, 8).equals(Buffer.from([137,80,78,71,13,10,26,10])) && bytes.toString('ascii', 12, 16) === 'IHDR') extension = 'png';
  else if (bytes.length >= 4 && bytes[0] === 255 && bytes[1] === 216 && bytes[2] === 255 && bytes[bytes.length - 2] === 255 && bytes[bytes.length - 1] === 217) extension = 'jpg';
  else if (bytes.length >= 14 && ['GIF87a','GIF89a'].includes(bytes.toString('ascii',0,6)) && bytes[bytes.length - 1] === 59) extension = 'gif';
  else if (bytes.length >= 20 && bytes.toString('ascii',0,4) === 'RIFF' && bytes.toString('ascii',8,12) === 'WEBP' && bytes.readUInt32LE(4) === bytes.length - 8) extension = 'webp';
  else throw new Error('Use a valid PNG, JPEG, WebP or GIF image. SVG and other active content are not supported.');
  return { id: createHash('sha256').update(bytes).digest('hex') + '.' + extension, type: formats[extension], bytes };
}
export function verifiedImage(bytes: Buffer, id: string) {
  const image = inspectImage(bytes);
  if (image.id !== id) throw new Error('Image bytes do not match the registered identifier.');
  return image;
}
export async function attachmentImage(form: FormData) {
  const file = form.get('file');
  if (!(file instanceof File) || form.has('url') || file.size > maxImageBytes) throw new Error('Attach one image up to 5 MB.');
  const image = inspectImage(Buffer.from(await file.arrayBuffer()));
  if (file.type && file.type !== image.type) throw new Error('Image MIME type does not match its file content.');
  return image;
}
