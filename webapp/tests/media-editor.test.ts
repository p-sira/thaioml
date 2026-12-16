import { Editor } from '@tiptap/core';
import StarterKit from '@tiptap/starter-kit';
import { Markdown } from 'tiptap-markdown';
import { MarkdownImage, imageSnapshot, validateMarkdownImageRoundTrip } from '@/components/cms/extensions/MarkdownImage';
import { mediaPath } from '@/lib/article-media';
import type { MarkdownStorage } from 'tiptap-markdown';

const src = mediaPath('bacteria', 'a'.repeat(64) + '.png');
it('round-trips nested images, caption quotes and ordinary external figure links', () => {
  const body = `- Figure:\n  - ![Gram stain](${src} "A \\"quoted\\" caption; source; license")\n  - [External figure](https://commons.wikimedia.org/wiki/File:Example.jpg)\n`;
  const editor = new Editor({ extensions: [StarterKit, Markdown, MarkdownImage], content: body });
  try {
    expect(imageSnapshot(editor.state.doc)).toEqual([{ src, alt: 'Gram stain', title: 'A "quoted" caption; source; license' }]);
    const storage = editor.storage as unknown as { markdown: MarkdownStorage };
    const serialized = storage.markdown.getMarkdown();
    expect(serialized).toContain('[External figure](https://commons.wikimedia.org/wiki/File:Example.jpg)');
    expect(() => validateMarkdownImageRoundTrip(editor, serialized)).not.toThrow();
    expect(() => validateMarkdownImageRoundTrip(editor, 'Figure gone')).toThrow('cannot be saved');
    expect(editor.view.dom.querySelector('img')?.getAttribute('src')).toBe(src);
  } finally { editor.destroy(); }
});
it('does not fetch unmanaged embedded URLs in the editor', () => {
  const editor = new Editor({ extensions: [StarterKit, Markdown, MarkdownImage], content: '![External](https://example.org/image.png)' });
  try {
    expect(editor.view.dom.querySelector('img[src]')).toBeNull();
    expect(editor.view.dom.querySelector('[data-media-src]')?.getAttribute('data-media-src')).toBe('https://example.org/image.png');
  } finally { editor.destroy(); }
});
it('preserves independently sized occurrences of the same image and fetches the original asset', () => {
  const body = `![Small](${src}#size=small "Caption")\n\n![Large](${src}#size=large "Caption")\n\n![Default](${src} "Caption")`;
  const editor = new Editor({ extensions: [StarterKit, Markdown, MarkdownImage], content: body });
  try {
    const images = [...editor.view.dom.querySelectorAll<HTMLImageElement>('.editor-media-image img')];
    expect(images.map(image => image.closest<HTMLElement>('.editor-media-image')?.dataset.imageSize)).toEqual(['small', 'large', 'medium']);
    expect(images.map(image => image.getAttribute('src'))).toEqual([src, src, src]);
    const storage = editor.storage as unknown as { markdown: MarkdownStorage };
    const serialized = storage.markdown.getMarkdown();
    expect(() => validateMarkdownImageRoundTrip(editor, serialized)).not.toThrow();
    expect(() => validateMarkdownImageRoundTrip(editor, serialized.replace('#size=large', ''))).toThrow('display size');
    editor.commands.setNodeSelection(1);
    editor.commands.updateAttributes('image', { src: src + '#size=full' });
    expect(editor.view.dom.querySelector<HTMLElement>('.editor-media-image')?.dataset.imageSize).toBe('full');
    expect(storage.markdown.getMarkdown()).toContain('#size=full');
  } finally { editor.destroy(); }
});
it('renders the stored caption as plain text and updates it without duplicating it in Markdown', () => {
  const editor = new Editor({ extensions: [StarterKit, Markdown, MarkdownImage], content: `![Figure](${src} "Caption; source; license")` });
  try {
    expect(editor.view.dom.querySelector('.article-media-caption')?.textContent).toBe('Caption; source; license');
    editor.commands.setNodeSelection(1);
    editor.commands.updateAttributes('image', { title: '<b>Revised caption</b>; source; license' });
    const caption = editor.view.dom.querySelector('.article-media-caption');
    expect(caption?.textContent).toBe('<b>Revised caption</b>; source; license');
    expect(caption?.querySelector('b')).toBeNull();
    const storage = editor.storage as unknown as { markdown: MarkdownStorage };
    const serialized = storage.markdown.getMarkdown();
    expect(serialized.match(/Revised caption/g)).toHaveLength(1);
    expect(() => validateMarkdownImageRoundTrip(editor, serialized)).not.toThrow();
    editor.commands.setContent(editor.getHTML());
    expect(imageSnapshot(editor.state.doc)).toEqual([{ src, alt: 'Figure', title: '<b>Revised caption</b>; source; license' }]);
  } finally { editor.destroy(); }
});

it('decorates figure-only paragraphs without changing their Markdown boundaries', () => {
  const figure = (alt: string, size = 'small') => `![${alt}](${src}#size=${size} "Caption ${alt}")`;
  const body = [figure('A'), figure('B'), 'Prose ' + figure('C'), figure('D', 'full'), '![External](https://example.org/image.png)'].join('\n\n');
  const editor = new Editor({ extensions: [StarterKit, Markdown, MarkdownImage], content: body });
  try {
    const paragraphs = [...editor.view.dom.querySelectorAll('p')];
    expect(paragraphs.map(p => p.classList.contains('editor-figure-paragraph'))).toEqual([true, true, false, true, false]);
    expect(paragraphs[3].classList.contains('editor-figure-full')).toBe(true);
    const storage = editor.storage as unknown as { markdown: MarkdownStorage };
    const serialized = storage.markdown.getMarkdown();
    expect(serialized.trim()).toBe(body);
    expect(() => validateMarkdownImageRoundTrip(editor, serialized)).not.toThrow();
    editor.commands.setTextSelection(1);
    editor.commands.insertContent('Text ');
    expect(editor.view.dom.querySelector('p')?.classList.contains('editor-figure-paragraph')).toBe(false);
    editor.commands.undo();
    expect(editor.view.dom.querySelector('p')?.classList.contains('editor-figure-paragraph')).toBe(true);
  } finally { editor.destroy(); }
});
