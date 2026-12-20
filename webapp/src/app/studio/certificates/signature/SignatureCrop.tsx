'use client';

import { useEffect, useRef, useState, type PointerEvent } from 'react';
import { Button } from '@/components/ui/Button';
import { signatureHeight, signatureImage, signatureWidth } from '@/lib/handwritten-signature';

const types = ['image/png', 'image/jpeg', 'image/webp'];
const fullCrop = { left: 0, top: 0, right: 100, bottom: 100 };
type Edge = keyof typeof fullCrop;

export default function SignatureCrop({ onApply, onCancel }: {
  onApply: (image: { png: string }) => void;
  onCancel: () => void;
}) {
  const [source, setSource] = useState('');
  const [previewWidth, setPreviewWidth] = useState(0);
  const ready = previewWidth > 0;
  const [crop, setCrop] = useState(fullCrop);
  const [error, setError] = useState('');
  const image = useRef<HTMLImageElement>(null);
  const drag = useRef<{ id: number; x: number; y: number } | null>(null);

  useEffect(() => () => { if (source) URL.revokeObjectURL(source); }, [source]);

  function choose(file: File) {
    setSource('');
    setPreviewWidth(0);
    setCrop(fullCrop);
    setError('');
    if (!types.includes(file.type) || file.size > 20 * 1024 * 1024) {
      setError('Choose a PNG, JPEG, or WebP image up to 20 MB.');
      return;
    }
    setSource(URL.createObjectURL(file));
  }

  function position(event: PointerEvent<HTMLDivElement>) {
    const bounds = event.currentTarget.getBoundingClientRect();
    const percent = (offset: number, size: number) => Math.round(Math.min(100, Math.max(0, offset * 100 / size)) * 10) / 10;
    return { x: percent(event.clientX - bounds.left, bounds.width), y: percent(event.clientY - bounds.top, bounds.height) };
  }

  function start(event: PointerEvent<HTMLDivElement>) {
    if (event.button !== 0 || drag.current) return;
    event.currentTarget.setPointerCapture(event.pointerId);
    drag.current = { id: event.pointerId, ...position(event) };
  }

  function move(event: PointerEvent<HTMLDivElement>) {
    const origin = drag.current;
    if (origin?.id !== event.pointerId) return;
    const { x, y } = position(event);
    if (x === origin.x || y === origin.y) return;
    setCrop({ left: Math.min(x, origin.x), right: Math.max(x, origin.x),
      top: Math.min(y, origin.y), bottom: Math.max(y, origin.y) });
  }

  function stop(event: PointerEvent<HTMLDivElement>) {
    if (drag.current?.id === event.pointerId) drag.current = null;
  }

  function apply() {
    const original = image.current;
    if (!original || !ready) return;
    const x = Math.floor(original.naturalWidth * crop.left / 100);
    const y = Math.floor(original.naturalHeight * crop.top / 100);
    const width = Math.ceil(original.naturalWidth * crop.right / 100) - x;
    const height = Math.ceil(original.naturalHeight * crop.bottom / 100) - y;
    const scale = Math.min(signatureWidth / width, signatureHeight / height, 1);
    const canvas = document.createElement('canvas');
    canvas.width = Math.max(1, Math.round(width * scale));
    canvas.height = Math.max(1, Math.round(height * scale));
    try {
      const context = canvas.getContext('2d');
      if (!context) throw new Error();
      context.drawImage(original, x, y, width, height, 0, 0, canvas.width, canvas.height);
      const result = signatureImage.safeParse({ png: canvas.toDataURL('image/png').split(',')[1] });
      if (!result.success) throw new Error();
      onApply(result.data);
    } catch {
      setError('Could not crop this image. Try another image.');
    }
  }

  const edges: { edge: Edge; label: string; min: number; max: number }[] = [
    { edge: 'left', label: 'Left edge', min: 0, max: crop.right - 0.1 },
    { edge: 'right', label: 'Right edge', min: crop.left + 0.1, max: 100 },
    { edge: 'top', label: 'Top edge', min: 0, max: crop.bottom - 0.1 },
    { edge: 'bottom', label: 'Bottom edge', min: crop.top + 0.1, max: 100 },
  ];

  return <div className="max-w-lg space-y-4">
    <label className="block space-y-1 text-sm">
      <span className="block font-medium">Signature image</span>
      <input type="file" accept={types.join(',')} className="max-w-full"
        onChange={event => {
          const file = event.currentTarget.files?.[0];
          if (file) choose(file);
        }} />
    </label>
    {source && <>
      {ready && <p className="text-sm">Drag a box around your signature, or adjust the crop edges below.</p>}
      <div className="relative max-w-full overflow-hidden rounded-lg bg-white" style={{ width: previewWidth }}
        onPointerDown={ready ? start : undefined} onPointerMove={move}
        onPointerUp={event => { move(event); stop(event); }} onPointerCancel={stop} onLostPointerCapture={stop}>
        {/* eslint-disable-next-line @next/next/no-img-element -- Local object URL for cropping. */}
        <img key={source} ref={image} src={source} alt="Original signature image" draggable={false}
          className="block h-auto w-full touch-none select-none cursor-crosshair"
          onLoad={event => {
            const { naturalWidth, naturalHeight } = event.currentTarget;
            setPreviewWidth(Math.min(naturalWidth, 384 * naturalWidth / naturalHeight));
          }}
          onError={() => { setSource(''); setPreviewWidth(0); setError('Could not open this image. Try another image.'); }} />
        {ready && <div aria-hidden="true"
          className="pointer-events-none absolute border-2 border-white shadow-[0_0_0_9999px_#0009]"
          style={{ left: `${crop.left}%`, top: `${crop.top}%`, right: `${100 - crop.right}%`, bottom: `${100 - crop.bottom}%` }} />}
      </div>
      {ready && <details className="text-sm">
        <summary className="cursor-pointer">Adjust crop edges</summary>
        <div className="mt-2 grid grid-cols-2 gap-2">
          {edges.map(({ edge, label, min, max }) => <label key={edge}>
            {label}
            <input className="block w-full" type="range" min={min} max={max} step={0.1} value={crop[edge]}
              onChange={event => setCrop({ ...crop, [edge]: event.currentTarget.valueAsNumber })} />
          </label>)}
        </div>
      </details>}
    </>}
    <div className="flex flex-wrap gap-2">
      <Button disabled={!ready} onClick={apply}>Use crop</Button>
      <Button variant="secondary" onClick={onCancel}>Cancel attachment</Button>
    </div>
    {error && <p role="alert">{error}</p>}
  </div>;
}
