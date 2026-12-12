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
