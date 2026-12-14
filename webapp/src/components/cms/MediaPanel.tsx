'use client';

import { useState } from 'react';
import { MessageDialog } from '@/components/ui/Modal';
import type { Editor } from '@tiptap/core';
import { NodeSelection } from '@tiptap/pm/state';
import { useEditorState } from '@tiptap/react';
import { acceptedImageTypes, maxImageBytes, mediaPath, parseArticleImagePath, articleImagePath, imageDisplaySizes, imageDisplaySizeLabels, defaultImageDisplaySize, isImageDisplaySize, type ImageDisplaySize, type MediaInventory } from '@/lib/article-media';
import { imageSnapshot } from './extensions/MarkdownImage';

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
  const [caption, setCaption] = useState('');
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
  const selectedMedia = selectedImage && parseArticleImagePath(selectedImage.src);
  const usedIds = new Set(images.map(image => parseArticleImagePath(image.src)).filter(media => media?.slug === slug).map(media => media?.id));

  function insertImage(src: string) {
    if (!editor.isEditable || !editor.chain().focus().insertContent({ type: 'image', attrs: { src: articleImagePath(src, size), alt: alt.trim(), title: caption.trim() } }).run()) {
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
        if (!caption.trim()) throw new Error('Enter a caption with creator, source and license.');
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
          if (!editor.chain().focus().insertContent({ type: 'image', attrs: { src: articleImagePath(src, size), alt: alt.trim(), title: caption.trim() } }).run()) throw new Error('Image uploaded; select it from the inventory to insert it.');
        }
      }
      setAlt(''); setCaption(''); setSize(defaultImageDisplaySize); setUrl(''); setFile(null); setSelectedId(null); setRightsConfirmed(false);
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
          <label className="block">Caption, creator, source and license<textarea className={inputClass} value={caption} onChange={event => setCaption(event.target.value)} maxLength={2000} /></label>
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
          <button type="button" onClick={() => void insert()} disabled={!alt.trim() || (mode !== 'link' && !selectedId && !canManage)} className="rounded border border-border bg-background px-3 py-1.5 disabled:opacity-50">{mode === 'link' && !selectedId ? 'Insert link' : 'Insert image'}</button>
          {selectedImage && <><button type="button" className="underline" onClick={() => {
            setMode('file');
            setSelectedId(selectedMedia?.id ?? null);
            setAlt(selectedImage.alt || '');
            setCaption(selectedImage.title || '');
            setSize(selectedMedia?.size ?? defaultImageDisplaySize);
          }}>Load selected image details</button>
          <button type="button" className="underline" disabled={!alt.trim() || !caption.trim()} onClick={() => editor.chain().focus().updateAttributes('image', { alt: alt.trim(), title: caption.trim() }).run()}>Update selected image</button>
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
