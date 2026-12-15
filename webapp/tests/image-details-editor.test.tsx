import '@testing-library/jest-dom';
import { Editor } from '@tiptap/core';
import StarterKit from '@tiptap/starter-kit';
import { Markdown, type MarkdownStorage } from 'tiptap-markdown';
import { act, fireEvent, render, screen } from '@testing-library/react';
import { ImageDetailsGestures } from '@/components/cms/ImageDetailsDialog';
import { MarkdownImage, imageSnapshot, validateMarkdownImageRoundTrip } from '@/components/cms/extensions/MarkdownImage';
import { mediaPath } from '@/lib/article-media';
import { formatImageAttribution } from '@/lib/image-attribution';

const src = mediaPath('bacteria', 'a'.repeat(64) + '.png');
const attribution = { caption: 'Gram stain', creator: 'Original author', source: 'Original work', license: 'CC BY 4.0', notes: 'Labels highlighted' };
const title = formatImageAttribution(attribution);

function makeEditor(body: string) {
  return new Editor({ extensions: [StarterKit, Markdown, MarkdownImage], content: body });
}

function openDetails(editor: Editor, occurrence = 0) {
  fireEvent.doubleClick(editor.view.dom.querySelectorAll('.editor-media-image img')[occurrence]);
}

it('prefills details and updates only the selected occurrence with a single undoable edit', () => {
  const editor = makeEditor(`![First](${src} "${title}")\n\n![Second](${src}#size=large "${title}")`);
  const view = render(<ImageDetailsGestures editor={editor} disabled={false} />);
  try {
    expect(screen.queryByRole('button', { name: 'Edit image details' })).not.toBeInTheDocument();
    const before = imageSnapshot(editor.state.doc);
    openDetails(editor, 1);
    expect(screen.getByLabelText('Alternative text')).toHaveValue('Second');
    expect(screen.getByLabelText('Caption (required)')).toHaveValue(attribution.caption);
    expect(screen.getByLabelText('Creator (required)')).toHaveValue(attribution.creator);
    expect(screen.getByLabelText('Source (required)')).toHaveValue(attribution.source);
    expect(screen.getByLabelText('License (required)')).toHaveValue(attribution.license);
    expect(screen.getByLabelText('Modification and attribution notes (if applicable)')).toHaveValue(attribution.notes);
    expect(screen.getByLabelText('Display size')).toHaveValue('large');
    fireEvent.change(screen.getByLabelText('Alternative text'), { target: { value: 'Revised second' } });
    fireEvent.change(screen.getByLabelText('Caption (required)'), { target: { value: 'Revised caption' } });
    fireEvent.change(screen.getByLabelText('Display size'), { target: { value: 'small' } });
    fireEvent.click(screen.getByRole('button', { name: 'Apply changes' }));
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    expect(imageSnapshot(editor.state.doc)).toEqual([before[0], {
      src: `${src}#size=small`, alt: 'Revised second', title: formatImageAttribution({ ...attribution, caption: 'Revised caption' }),
    }]);
    const markdown = (editor.storage as unknown as { markdown: MarkdownStorage }).markdown.getMarkdown();
    expect(() => validateMarkdownImageRoundTrip(editor, markdown)).not.toThrow();
    act(() => { editor.commands.undo(); });
    expect(imageSnapshot(editor.state.doc)).toEqual(before);
  } finally { view.unmount(); editor.destroy(); }
});

it('preserves a legacy attribution for size changes and requires complete fields for attribution changes', () => {
  const legacy = 'Gram stain, original author; CC BY 4.0. Labels highlighted.';
  const editor = makeEditor(`![Figure](${src} "${legacy}")`);
  const view = render(<ImageDetailsGestures editor={editor} disabled={false} />);
  try {
    openDetails(editor);
    expect(screen.getByText(legacy)).toBeInTheDocument();
    fireEvent.change(screen.getByLabelText('Display size'), { target: { value: 'full' } });
    fireEvent.click(screen.getByRole('button', { name: 'Apply changes' }));
    expect(imageSnapshot(editor.state.doc)).toEqual([{ src: `${src}#size=full`, alt: 'Figure', title: legacy }]);
    openDetails(editor);
    fireEvent.change(screen.getByLabelText('Caption (required)'), { target: { value: 'New caption' } });
    expect(screen.getByRole('button', { name: 'Apply changes' })).toBeDisabled();
    fireEvent.click(screen.getByRole('button', { name: 'Cancel' }));
    expect(imageSnapshot(editor.state.doc)[0].title).toBe(legacy);
  } finally { view.unmount(); editor.destroy(); }
});

it('refuses to edit a stale target when the document changes while the dialog is open', () => {
  const editor = makeEditor(`![Figure](${src} "${title}")`);
  const view = render(<ImageDetailsGestures editor={editor} disabled={false} />);
  try {
    openDetails(editor);
    fireEvent.change(screen.getByLabelText('Alternative text'), { target: { value: 'Revised' } });
    act(() => { editor.commands.setContent('Different document'); });
    fireEvent.click(screen.getByRole('button', { name: 'Apply changes' }));
    expect(screen.getByRole('alert')).toHaveTextContent('The article changed');
    expect(editor.getText()).toBe('Different document');
  } finally { view.unmount(); editor.destroy(); }
});

it('opens the exact image occurrence on double-click without a toolbar button', () => {
  const editor = makeEditor(`![First](${src} "${title}")\n\n![Second](${src} "${title}")`);
  const view = render(<ImageDetailsGestures editor={editor} disabled={false} />);
  try {
    const captions = editor.view.dom.querySelectorAll('.article-media-caption');
    fireEvent.doubleClick(captions[1]);
    expect(screen.getByRole('dialog', { name: 'Edit image details' })).toBeInTheDocument();
    expect(screen.getByLabelText('Alternative text')).toHaveValue('Second');
    fireEvent.click(screen.getByRole('button', { name: 'Cancel' }));
    expect(screen.queryByRole('button', { name: 'Edit image details' })).not.toBeInTheDocument();
    view.rerender(<ImageDetailsGestures editor={editor} disabled />);
    fireEvent.doubleClick(captions[0]);
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
  } finally { view.unmount(); editor.destroy(); }
});

it('recognizes a double tap on the same image without opening on a single tap or drag', () => {
  const editor = makeEditor(`![First](${src} "${title}")\n\n![Second](${src} "${title}")`);
  const view = render(<ImageDetailsGestures editor={editor} disabled={false} />);
  try {
    const images = editor.view.dom.querySelectorAll('.editor-media-image img');
    function pointer(element: Element, type: string, x: number) {
      const event = new MouseEvent(type, { bubbles: true, cancelable: true, clientX: x, clientY: 10 });
      Object.defineProperties(event, { pointerType: { value: 'touch' }, pointerId: { value: 1 }, isPrimary: { value: true } });
      fireEvent(element, event);
    }
    function tap(element: Element) {
      pointer(element, 'pointerdown', 10);
      pointer(element, 'pointerup', 10);
    }
    tap(images[0]);
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    tap(images[1]);
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    pointer(images[1], 'pointerdown', 10);
    pointer(images[1], 'pointerup', 100);
    tap(images[1]);
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    tap(images[1]);
    expect(screen.getByLabelText('Alternative text')).toHaveValue('Second');
  } finally { view.unmount(); editor.destroy(); }
});
