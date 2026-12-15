'use client';

import { useEffect, useState } from 'react';
import type { Editor } from '@tiptap/core';
import { NodeSelection } from '@tiptap/pm/state';
import { Modal } from '@/components/ui/Modal';
import { Button } from '@/components/ui/Button';
import { articleImagePath, parseArticleImagePath } from '@/lib/article-media';
import { emptyImageAttribution, formatImageAttribution, legacyImageLicense, parseImageAttribution } from '@/lib/image-attribution';
import ImageDetailsFields, { imageDetailsInputClass } from './ImageDetailsFields';

function imageAt(editor: Editor, pos: number) {
  const node = editor.state.doc.nodeAt(pos);
  if (node?.type.name !== 'image') return null;
  const media = parseArticleImagePath(node.attrs.src);
  return media ? { doc: editor.state.doc, pos, node, media } : null;
}

type ImageTarget = NonNullable<ReturnType<typeof imageAt>>;

function ImageDetailsDialog({ editor, target, disabled, onClose }: {
  editor: Editor;
  target: ImageTarget;
  disabled: boolean;
  onClose: () => void;
}) {
  const originalTitle = target.node.attrs.title || '';
  const originalAttribution = parseImageAttribution(originalTitle);
  const legacyLicense = legacyImageLicense(originalTitle);
  const initialAttribution = originalAttribution ?? { ...emptyImageAttribution, license: legacyLicense };
  const [alt, setAlt] = useState<string>(target.node.attrs.alt || '');
  const [attribution, setAttribution] = useState(initialAttribution);
  const [size, setSize] = useState(target.media.size);
  const [error, setError] = useState('');
  const unchanged = (Object.keys(initialAttribution) as (keyof typeof initialAttribution)[]).every(field => attribution[field] === initialAttribution[field]);
  let title = '';
  let attributionError = '';
  try {
    title = legacyLicense && unchanged ? originalTitle : formatImageAttribution(attribution);
  } catch (err) {
    attributionError = err instanceof Error ? err.message : 'Invalid image attribution.';
  }

  function save() {
    if (disabled || !editor.isEditable || !alt.trim() || !title) return;
    if (editor.state.doc !== target.doc) {
      setError('The article changed while this dialog was open. Close it and select the image again.');
      return;
    }
    const src = size === target.media.size ? target.node.attrs.src : articleImagePath(target.media.path, size);
    const attrs = { ...target.node.attrs, src, alt: alt.trim(), title };
    if (!target.node.hasMarkup(target.node.type, attrs, target.node.marks)) {
      const transaction = editor.state.tr.setNodeMarkup(target.pos, undefined, attrs, target.node.marks);
      transaction.setSelection(NodeSelection.create(transaction.doc, target.pos));
      editor.view.dispatch(transaction);
    }
    onClose();
  }

  return <Modal title="Edit image details" onClose={onClose} closeOnOutside={false}>
    <form className="p-5 space-y-3" onSubmit={event => { event.preventDefault(); save(); }}>
      <fieldset disabled={disabled} className="space-y-3">
        <label className="block">Alternative text<input data-dialog-focus className={imageDetailsInputClass} value={alt} onChange={event => setAlt(event.target.value)} maxLength={500} required /></label>
        <ImageDetailsFields attribution={attribution} onFieldChange={(field, value) => setAttribution(current => ({ ...current, [field]: value }))}
          size={size} onSizeChange={setSize} title={title} legacyAttribution={originalAttribution ? undefined : originalTitle} required={!legacyLicense || !unchanged} />
        {attributionError && <p className="text-foreground-muted">{attributionError}</p>}
      </fieldset>
      {error && <p role="alert" className="text-red-600">{error}</p>}
      <div className="flex justify-end gap-2 border-t border-border pt-3">
        <Button type="button" variant="ghost" onClick={onClose}>Cancel</Button>
        <Button type="submit" disabled={disabled || !alt.trim() || !title}>Apply changes</Button>
      </div>
    </form>
  </Modal>;
}

export function ImageDetailsGestures({ editor, disabled }: {
  editor: Editor;
  disabled: boolean;
}) {
  const [target, setTarget] = useState<ImageTarget | null>(null);
  useEffect(() => {
    if (disabled || target) return;
    const dom = editor.view.dom;
    const imageElement = (event: Event) => event.target instanceof Element ? event.target.closest('.editor-media-image[data-media-src]') : null;
    function open(element: Element) {
      if (!editor.isEditable || !dom.contains(element)) return false;
      const pos = editor.view.posAtDOM(element, 0);
      const image = imageAt(editor, pos);
      if (!image || editor.view.nodeDOM(pos) !== element) return false;
      editor.commands.setNodeSelection(pos);
      setTarget(image);
      return true;
    }
    function doubleClick(event: MouseEvent) {
      const element = imageElement(event);
      if (element && event.button === 0 && open(element)) event.preventDefault();
    }
    type Tap = { element: Element; x: number; y: number; time: number };
    let down: (Tap & { id: number }) | null = null;
    let lastTap: Tap | null = null;
    const closeEnough = (tap: Tap, event: PointerEvent) => Math.hypot(tap.x - event.clientX, tap.y - event.clientY) <= 24;
    function pointerDown(event: PointerEvent) {
      const element = imageElement(event);
      if (event.pointerType !== 'touch' || !event.isPrimary || !element) {
        down = lastTap = null;
        return;
      }
      down = { element, id: event.pointerId, x: event.clientX, y: event.clientY, time: event.timeStamp };
    }
    function pointerUp(event: PointerEvent) {
      const start = down;
      down = null;
      if (!start || start.id !== event.pointerId || imageElement(event) !== start.element || !closeEnough(start, event) || event.timeStamp - start.time > 350) {
        lastTap = null;
        return;
      }
      if (lastTap?.element === start.element && event.timeStamp - lastTap.time <= 350 && closeEnough(lastTap, event)) {
        lastTap = null;
        if (open(start.element)) event.preventDefault();
      } else {
        lastTap = { element: start.element, x: event.clientX, y: event.clientY, time: event.timeStamp };
      }
    }
    function cancelTap() { down = lastTap = null; }
    dom.addEventListener('dblclick', doubleClick);
    dom.addEventListener('pointerdown', pointerDown);
    dom.addEventListener('pointerup', pointerUp);
    dom.addEventListener('pointercancel', cancelTap);
    return () => {
      dom.removeEventListener('dblclick', doubleClick);
      dom.removeEventListener('pointerdown', pointerDown);
      dom.removeEventListener('pointerup', pointerUp);
      dom.removeEventListener('pointercancel', cancelTap);
    };
  }, [editor, disabled, target]);
  return target ? <ImageDetailsDialog editor={editor} target={target} disabled={disabled} onClose={() => setTarget(null)} /> : null;
}
