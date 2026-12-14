'use client';

import { useState } from 'react';
import { MessageDialog } from '@/components/ui/Modal';
import type { Editor } from '@tiptap/core';
import { NodeSelection } from '@tiptap/pm/state';
import { useEditorState } from '@tiptap/react';
import { acceptedImageTypes, maxImageBytes, mediaPath, parseArticleImagePath, articleImagePath, imageDisplaySizes, imageDisplaySizeLabels, defaultImageDisplaySize, isImageDisplaySize, type ImageDisplaySize, type MediaInventory } from '@/lib/article-media';
import { imageSnapshot } from './extensions/MarkdownImage';
import { emptyImageAttribution, formatImageAttribution, imageLicenses, legacyImageLicense, otherImageLicense, parseImageAttribution } from '@/lib/image-attribution';

type InputMode = 'link' | 'url' | 'file';
interface MediaPanelProps {
  editor: Editor;
  slug: string;
  inventory: MediaInventory;
  busy: boolean;
  canManage: boolean;
  canInsert: boolean;
  onUpload: (form: FormData) => Promise<string>;
  onRemove: (id: string) => Promise<void>;
  onClose: () => void;
}

export default function MediaPanel({ editor, slug, inventory, busy, canManage, canInsert, onUpload, onRemove, onClose }: MediaPanelProps) {
  const [mode, setMode] = useState<InputMode>('link');
  const [url, setUrl] = useState('');
  const [file, setFile] = useState<File | null>(null);
  const [alt, setAlt] = useState('');
  const [attribution, setAttribution] = useState(emptyImageAttribution);
  const [legacyAttribution, setLegacyAttribution] = useState('');
  const [size, setSize] = useState<ImageDisplaySize>(defaultImageDisplaySize);
  const [rightsConfirmed, setRightsConfirmed] = useState(false);
  const [error, setError] = useState('');
  const [removeId, setRemoveId] = useState<string | null>(null);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const { images, selectedImage } = useEditorState({ editor, selector: ({ editor }) => {
    const selected = editor.state.selection;
    return {
      images: imageSnapshot(editor.state.doc),
      selectedImage: selected instanceof NodeSelection && selected.node.type.name === 'image' ? selected.node.attrs : null,
    };
  } });
  const inputClass = 'w-full rounded border border-border bg-background p-2 text-sm';
  const insertingImage = mode !== 'link' || Boolean(selectedId);
  const selectedMedia = selectedImage && parseArticleImagePath(selectedImage.src);
  const usedIds = new Set(images.map(image => parseArticleImagePath(image.src)).filter(media => media?.slug === slug).map(media => media?.id));
  const customLicense = attribution.license === otherImageLicense || attribution.license.startsWith(`${otherImageLicense}: `);
  let title = '';
  try { title = formatImageAttribution(attribution); } catch { /* incomplete form */ }
  function setField(field: keyof typeof attribution, value: string) {
    setAttribution(current => ({ ...current, [field]: value }));
  }

  function insertImage(src: string) {
    if (!editor.isEditable || !editor.chain().focus().insertContent({ type: 'image', attrs: { src: articleImagePath(src, size), alt: alt.trim(), title: formatImageAttribution(attribution) } }).run()) {
      throw new Error('Image insertion failed. Select an article paragraph and try again.');
    }
  }
  async function insert() {
    setError('');
    try {
      if (!canInsert || !alt.trim()) throw new Error('Enter descriptive alternative text or a link label.');
      if (mode === 'link' && !selectedId) {
        const destination = new URL(url.trim());
        if (destination.protocol !== 'https:' || destination.username || destination.password) throw new Error('Use a public HTTPS source URL.');
        if (!editor.chain().focus().insertContent({ type: 'text', text: alt.trim(), marks: [{ type: 'link', attrs: { href: destination.href } }] }).run()) throw new Error('Link insertion failed.');
      } else {
        const title = formatImageAttribution(attribution);
        if (selectedId) {
          insertImage(mediaPath(slug, selectedId));
        } else {
          if (!canManage || !rightsConfirmed) throw new Error('Save the draft and confirm image rights and privacy first.');
          const form = new FormData();
          form.set('rightsConfirmed', 'true');
          if (mode === 'file') {
            if (!file || !acceptedImageTypes.includes(file.type) || file.size > maxImageBytes) throw new Error('Choose PNG, JPEG, WebP or GIF up to 5 MB.');
            form.set('file', file);
          } else form.set('url', url.trim());
          const src = await onUpload(form);
          // The parent holds the saved SHA and inventory; insert after it has
          // completed the upload even if the editor was locked during transfer.
          if (!editor.chain().focus().insertContent({ type: 'image', attrs: { src: articleImagePath(src, size), alt: alt.trim(), title } }).run()) throw new Error('Image uploaded; select it from the inventory to insert it.');
        }
      }
      setAlt(''); setAttribution(emptyImageAttribution); setLegacyAttribution(''); setSize(defaultImageDisplaySize); setUrl(''); setFile(null); setSelectedId(null); setRightsConfirmed(false);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Media operation failed.');
    }
  }
  return (
    <section aria-label="Article media" className="border-b border-border bg-surface p-4 space-y-3 text-sm">
      <div className="flex justify-between items-center"><h3 className="font-semibold">Article media</h3><button type="button" onClick={onClose} disabled={busy} className="underline">Close</button></div>
      <fieldset disabled={busy || !canInsert} className="space-y-2">
        <div className="flex flex-wrap gap-3">
          {([['link', 'Keep external link'], ['url', 'Import image URL'], ['file', 'Attach image']] as const).map(([value,label]) =>
            <label key={value} className="flex items-center gap-1"><input type="radio" name="media-mode" checked={mode === value && !selectedId} onChange={() => { setMode(value); setSelectedId(null); }} />{label}</label>)}
        </div>
        {selectedId ? <p>Insert stored image {selectedId.slice(0, 8)}</p> : mode === 'file'
          ? <label className="block">Image attachment<input type="file" className={inputClass} accept={acceptedImageTypes.join(',')} onChange={event => setFile(event.target.files?.[0] ?? null)} /></label>
          : <label className="block">{mode === 'link' ? 'Source page URL' : 'Direct image URL'}<input className={inputClass} type="url" value={url} onChange={event => setUrl(event.target.value)} /></label>}
        <label className="block">{mode === 'link' && !selectedId ? 'Link label' : 'Alternative text'}<input className={inputClass} value={alt} onChange={event => setAlt(event.target.value)} maxLength={500}/></label>
        {(mode !== 'link' || selectedId) && <>
          {legacyAttribution && <div className="rounded border border-border p-2"><p className="font-medium">Previous attribution</p><p className="break-words">{legacyAttribution}</p><p className="text-foreground-muted">Separate the existing information into the fields below, preserving any credits and modification details.</p></div>}
          <label className="block">Caption (required)<textarea className={inputClass} value={attribution.caption} onChange={event => setField('caption', event.target.value)} maxLength={2000} required /></label>
          <label className="block">Creator (required)<input className={inputClass} value={attribution.creator} onChange={event => setField('creator', event.target.value)} maxLength={500} required /></label>
          <label className="block">Source (required)<input className={inputClass} value={attribution.source} onChange={event => setField('source', event.target.value)} placeholder="Source URL or original work" maxLength={1000} required /></label>
          <label className="block">License (required)<select className={inputClass} value={customLicense ? otherImageLicense : attribution.license} onChange={event => setField('license', event.target.value)} required>
            <option value="">Select license</option>
            {imageLicenses.map(license => <option key={license} value={license}>{license}</option>)}
            <option value={otherImageLicense}>{otherImageLicense}</option>
          </select></label>
          {customLicense && <label className="block">Permission or license terms (required)<textarea className={inputClass} value={attribution.license.slice(otherImageLicense.length + 2)} onChange={event => setField('license', `${otherImageLicense}: ${event.target.value}`)} maxLength={500} required /></label>}
          <label className="block">Modification and attribution notes (if applicable)<textarea className={inputClass} value={attribution.notes} onChange={event => setField('notes', event.target.value)} maxLength={1000} /></label>
          {title && <p className="text-foreground-muted break-words">{title}</p>}
          <label className="block">Display size<select className={inputClass} value={size} onChange={event => { if (isImageDisplaySize(event.target.value)) setSize(event.target.value); }}>
            {imageDisplaySizes.map(value => <option key={value} value={value}>{imageDisplaySizeLabels[value]}</option>)}
          </select></label>
          {!selectedId && <label className="flex gap-2 items-start"><input type="checkbox" checked={rightsConfirmed} onChange={event => setRightsConfirmed(event.target.checked)} />I have verified reuse rights and removed unauthorized patient information, including identifying metadata.</label>}
        </>}
        {selectedMedia && <label className="block">Selected image display size<select className={inputClass} value={selectedMedia.size} onChange={event => {
          if (isImageDisplaySize(event.target.value)) editor.chain().focus().updateAttributes('image', { src: articleImagePath(selectedMedia.path, event.target.value) }).run();
        }}>
          {imageDisplaySizes.map(value => <option key={value} value={value}>{imageDisplaySizeLabels[value]}</option>)}
        </select></label>}
        <div className="flex gap-2 flex-wrap">
          <button type="button" onClick={() => void insert()} disabled={!alt.trim() || (insertingImage && (!title || (!selectedId && (!canManage || !rightsConfirmed))))} className="rounded border border-border bg-background px-3 py-1.5 disabled:opacity-50">{insertingImage ? 'Insert image' : 'Insert link'}</button>
          {selectedImage && <><button type="button" className="underline" onClick={() => {
            setMode('file');
            setSelectedId(selectedMedia?.id ?? null);
            setAlt(selectedImage.alt || '');
            const previous = selectedImage.title || '';
            const parsed = parseImageAttribution(previous);
            setAttribution(parsed ?? { ...emptyImageAttribution, license: legacyImageLicense(previous) });
            setLegacyAttribution(parsed ? '' : previous);
            setSize(selectedMedia?.size ?? defaultImageDisplaySize);
          }}>Load selected image details</button>
          <button type="button" className="underline" disabled={!alt.trim() || !title || !selectedMedia} onClick={() => {
            editor.chain().focus().updateAttributes('image', { alt: alt.trim(), title }).run();
            setLegacyAttribution('');
          }}>Update selected image</button>
          <button type="button" className="underline" onClick={() => editor.chain().focus().deleteSelection().run()}>Remove from article</button></>}
        </div>
      </fieldset>
      {!canManage && <p className="text-foreground-muted">Save the article before uploading or removing stored images.</p>}
      <p className="text-foreground-muted">Existing external links are unchanged. Attach raster images up to 5 MB; file metadata is preserved. URL imports require permission from the source server; otherwise download and attach the file. Remove an inserted image and save before deleting its unused upload. Git history is retained.</p>
      <div className="space-y-2">
        {Object.entries(inventory).map(([id,state]) => {
          const src = mediaPath(slug,id);
          const used = usedIds.has(id);
          return <div key={id} className="flex items-center flex-wrap gap-2 border-t border-border pt-2">
            <a href={src} target="_blank" rel="noreferrer" className="underline">Image {id.slice(0,8)}</a>
            <span>{state === 'retained' ? 'Published copy' : used ? 'In article' : 'Unused upload'}</span>
            <button type="button" disabled={busy || !canInsert} className="underline" onClick={() => {setSelectedId(id);setMode('file');}}>Insert</button>
            <button type="button" disabled={busy || !canManage || used} className="underline disabled:opacity-50" onClick={() => setRemoveId(id)}>{state === 'retained' ? 'Remove from draft' : 'Delete from draft storage'}</button>
          </div>;
        })}
      </div>
      {removeId && <MessageDialog title="Remove image?" message="Remove this unused image from the draft? Git history and published copies are retained."
        confirmLabel="Remove" onClose={() => setRemoveId(null)} onConfirm={() => {
          const id = removeId;
          setRemoveId(null);
          if (busy || !canManage || !Object.hasOwn(inventory, id) || usedIds.has(id)) return;
          setError('');
          void onRemove(id).catch(err => setError(err instanceof Error ? err.message : 'Deletion failed.'));
        }} />}
      {error && <p role="alert" className="text-red-600">{error}</p>}
    </section>
  );
}
