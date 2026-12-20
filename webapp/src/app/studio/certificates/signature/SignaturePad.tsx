'use client';

import { needsReload, reloadMessage } from '@/lib/studio-version';
import { useRef, useState, useTransition, type PointerEvent } from 'react';
import { useRouter } from 'next/navigation';
import { Button } from '@/components/ui/Button';
import {
  drawnSignature, maxSignatureStrokes, maxStrokePoints, signatureHeight, signatureImageSource, signaturePaths, signatureWidth,
  type DrawnSignature, type HandwrittenSignature, type SignaturePoint,
} from '@/lib/handwritten-signature';
import { saveSignature } from '../actions';
import SignatureCrop from './SignatureCrop';

type Props = { saved: { signature: HandwrittenSignature; revision: string } | null };

export default function SignaturePad({ saved }: Props) {
  const router = useRouter();
  const [strokes, setStrokes] = useState<DrawnSignature>([]);
  const [image, setImage] = useState<{ png: string } | null>(null);
  const [cropping, setCropping] = useState(false);
  const [activeStroke, setActiveStroke] = useState<SignaturePoint[]>([]);
  const pointer = useRef<number | null>(null);
  const points = useRef<SignaturePoint[]>([]);
  const [editing, setEditing] = useState(!saved);
  const [saving, setSaving] = useState(false);
  const [refreshing, refresh] = useTransition();
  const pending = saving || refreshing;
  const [error, setError] = useState('');

  function point(event: PointerEvent<SVGSVGElement>): SignaturePoint {
    const box = event.currentTarget.getBoundingClientRect();
    const x = Math.round((event.clientX - box.left) * signatureWidth / box.width);
    const y = Math.round((event.clientY - box.top) * signatureHeight / box.height);
    return [Math.min(signatureWidth, Math.max(0, x)), Math.min(signatureHeight, Math.max(0, y))];
  }

  function start(event: PointerEvent<SVGSVGElement>) {
    if (!editing || pending || pointer.current !== null || event.button !== 0 || strokes.length >= maxSignatureStrokes) return;
    event.currentTarget.setPointerCapture(event.pointerId);
    pointer.current = event.pointerId;
    points.current = [point(event)];
    setActiveStroke(points.current);
  }

  function append(event: PointerEvent<SVGSVGElement>) {
    if (pointer.current !== event.pointerId || points.current.length >= maxStrokePoints) return;
    const next = point(event);
    const last = points.current.at(-1);
    if (last && Math.hypot(next[0] - last[0], next[1] - last[1]) < 2) return;
    points.current = [...points.current, next];
    setActiveStroke(points.current);
  }

  function finish(event: PointerEvent<SVGSVGElement>, complete: boolean) {
    if (pointer.current !== event.pointerId) return;
    if (complete) append(event);
    const stroke = points.current;
    pointer.current = null;
    points.current = [];
    setActiveStroke([]);
    if (complete && stroke.length > 1) setStrokes(previous => [...previous, stroke]);
  }

  async function persist(value: HandwrittenSignature | null) {
    setSaving(true);
    setError('');
    try {
      const result = await saveSignature(value, saved?.revision ?? null);
      if (result.error) setError(result.error);
      else refresh(() => router.refresh());
    } catch (error) {
      setError(needsReload(error) ? reloadMessage : 'Studio could not confirm the change. Retry the same submission.');
    } finally {
      setSaving(false);
    }
  }

  const preview = editing ? image ?? [...strokes, activeStroke] : saved?.signature ?? [];
  const canSave = image || (!activeStroke.length && drawnSignature.safeParse(strokes).success);
  return <div className="space-y-4">
    <p>Draw with a mouse, stylus, or finger, or attach and crop an image. Your saved signature appears on the verification page and PDF of certificates you approve. Removing or replacing it affects future approvals.</p>
    {cropping ? <SignatureCrop onCancel={() => setCropping(false)}
      onApply={value => { setImage(value); setCropping(false); }} /> : <>
      <div className="max-w-lg overflow-hidden rounded-lg border border-border bg-white">
        {Array.isArray(preview) ?
          <svg viewBox={`0 0 ${signatureWidth} ${signatureHeight}`} preserveAspectRatio="none"
            className={`block w-full text-slate-900 ${editing ? 'touch-none select-none cursor-crosshair' : ''}`}
            role="img" aria-label={editing ? 'Handwritten signature drawing area' : 'Your saved handwritten signature'}
            onPointerDown={start} onPointerMove={append} onPointerUp={event => finish(event, true)}
            onPointerCancel={event => finish(event, false)} onLostPointerCapture={event => finish(event, false)}>
            <path d="M20 120H460" stroke="#cbd5e1" strokeWidth="1" />
            <g fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round">
              {signaturePaths(preview).map((path, index) => path && <path key={index} d={path} />)}
            </g>
          </svg> :
          // eslint-disable-next-line @next/next/no-img-element -- The cropped PNG is already sized for the signature.
          <img src={signatureImageSource(preview)} alt={editing ? 'Cropped signature' : 'Your saved handwritten signature'}
            className="block aspect-[16/5] w-full object-contain" />}
      </div>
      <div className="flex flex-wrap gap-2">
        {editing ? <>
          <Button disabled={pending || !canSave} onClick={() => void persist(image ?? strokes)}>Save signature</Button>
          <Button variant="secondary" disabled={pending || !!activeStroke.length}
            onClick={() => { setError(''); setCropping(true); }}>{image ? 'Attach another image' : 'Attach image'}</Button>
          {image ? <Button variant="secondary" disabled={pending} onClick={() => setImage(null)}>Use drawing pad</Button> :
            <Button variant="secondary" disabled={pending || !strokes.length || !!activeStroke.length}
              onClick={() => setStrokes([])}>Clear drawing</Button>}
          {saved && <Button type="button" variant="secondary" disabled={pending || !!activeStroke.length}
            onClick={() => { setStrokes([]); setImage(null); setEditing(false); setError(''); }}>Cancel</Button>}
        </> : <>
          <Button type="button" disabled={pending} onClick={() => setEditing(true)}>Replace signature</Button>
          <Button type="button" variant="secondary" disabled={pending} onClick={() => void persist(null)}>Remove saved signature</Button>
        </>}
      </div>
    </>}
    {pending && <p role="status">Saving signature settings…</p>}
    {error && <p role="alert">{error}</p>}
  </div>;
}
