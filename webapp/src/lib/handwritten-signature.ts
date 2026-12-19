import { z } from 'zod';

export const signatureWidth = 480;
export const signatureHeight = 150;
export const maxSignatureStrokes = 24;
export const maxStrokePoints = 300;
const point = z.tuple([z.number().int().min(0).max(signatureWidth), z.number().int().min(0).max(signatureHeight)]);
export const handwrittenSignature = z.array(z.array(point).min(2).max(maxStrokePoints)).min(1).max(maxSignatureStrokes)
  .refine(strokes => strokes.reduce((count, stroke) => count + stroke.length, 0) <= 1800 &&
    strokes.some(stroke => stroke.some(([x, y], index) => index > 0 && (x !== stroke[0][0] || y !== stroke[0][1]))));

export type SignaturePoint = z.infer<typeof point>;
export type HandwrittenSignature = z.infer<typeof handwrittenSignature>;

export function signaturePaths(strokes: HandwrittenSignature) {
  return strokes.map(stroke => stroke.map(([x, y], index) => `${index ? 'L' : 'M'}${x} ${y}`).join(' '));
}
