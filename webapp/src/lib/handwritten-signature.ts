import { z } from 'zod';

export const signatureWidth = 480;
export const signatureHeight = 150;
export const maxSignatureStrokes = 24;
export const maxStrokePoints = 300;
const point = z.tuple([z.number().int().min(0).max(signatureWidth), z.number().int().min(0).max(signatureHeight)]);
export const drawnSignature = z.array(z.array(point).min(2).max(maxStrokePoints)).min(1).max(maxSignatureStrokes)
  .refine(strokes => strokes.reduce((count, stroke) => count + stroke.length, 0) <= 1800 &&
    strokes.some(stroke => stroke.some(([x, y], index) => index > 0 && (x !== stroke[0][0] || y !== stroke[0][1]))));

export type SignaturePoint = z.infer<typeof point>;
export type DrawnSignature = z.infer<typeof drawnSignature>;

export const signatureImage = z.strictObject({
  png: z.base64().min(84).max(400_000).pipe(z.string().refine(png => {
    const header = atob(png.slice(0, 32));
    if (!header.startsWith('\x89PNG\r\n\x1a\n\0\0\0\rIHDR') ||
        !atob(png.slice(-20)).endsWith('\0\0\0\0IEND\xaeB\x60\x82')) return false;
    const dimension = (offset: number) => header.charCodeAt(offset) * 2 ** 24 +
      header.charCodeAt(offset + 1) * 2 ** 16 + header.charCodeAt(offset + 2) * 256 + header.charCodeAt(offset + 3);
    const width = dimension(16);
    const height = dimension(20);
    return width > 0 && width <= signatureWidth && height > 0 && height <= signatureHeight;
  })),
});

export const handwrittenSignature = z.union([drawnSignature, signatureImage]);
export type HandwrittenSignature = z.infer<typeof handwrittenSignature>;

export function signatureImageSource(image: z.infer<typeof signatureImage>) {
  return `data:image/png;base64,${image.png}`;
}

export function signaturePaths(strokes: DrawnSignature) {
  return strokes.map(stroke => stroke.map(([x, y], index) => `${index ? 'L' : 'M'}${x} ${y}`).join(' '));
}
