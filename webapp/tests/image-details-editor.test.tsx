import { chooseSelectOption } from './select-field-helpers';
import '@testing-library/jest-dom';
import { Editor } from '@tiptap/core';
import { NodeSelection } from '@tiptap/pm/state';
import StarterKit from '@tiptap/starter-kit';
import { Markdown, type MarkdownStorage } from 'tiptap-markdown';
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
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
    expect(screen.getByLabelText('License (required)')).toHaveTextContent(attribution.license);
    expect(screen.getByLabelText('Modification and attribution notes (if applicable)')).toHaveValue(attribution.notes);
    expect(screen.getByLabelText('Display size')).toHaveTextContent('Large (640 px)');
    fireEvent.change(screen.getByLabelText('Alternative text'), { target: { value: 'Revised second' } });
    fireEvent.change(screen.getByLabelText('Caption (required)'), { target: { value: 'Revised caption' } });
    chooseSelectOption(screen.getByLabelText('Display size'), 'Small (240 px)');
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
    chooseSelectOption(screen.getByLabelText('Display size'), 'Full width');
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

it('opens the exact image occurrence on double-click and suppresses the action when editing is disabled', () => {
  const editor = makeEditor(`![First](${src} "${title}")\n\n![Second](${src} "${title}")`);
  const view = render(<ImageDetailsGestures editor={editor} disabled={false} />);
  try {
    const captions = editor.view.dom.querySelectorAll('.article-media-caption');
    fireEvent.doubleClick(captions[1]);
    expect(screen.getByRole('dialog', { name: 'Edit image details' })).toBeInTheDocument();
    expect(screen.getByLabelText('Alternative text')).toHaveValue('Second');
    fireEvent.click(screen.getByRole('button', { name: 'Cancel' }));
    expect(screen.getByRole('button', { name: 'Edit image details' })).toBeInTheDocument();
    view.rerender(<ImageDetailsGestures editor={editor} disabled />);
    expect(screen.queryByRole('button', { name: 'Edit image details' })).not.toBeInTheDocument();
    fireEvent.doubleClick(captions[0]);
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
  } finally { view.unmount(); editor.destroy(); }
});

it('opens the selected image with Enter or the keyboard-focusable action and restores its selection and focus', async () => {
  const editor = makeEditor(`Before ![First](${src} "${title}") between ![Second](${src} "${title}") after`);
  const view = render(<ImageDetailsGestures editor={editor} disabled={false} />);
  const dom = editor.view.dom;
  document.body.append(dom);
  // JSDOM has no text layout. Exercise ProseMirror's in-line arrow navigation.
  const lineBoundary = jest.spyOn(editor.view, 'endOfTextblock').mockReturnValue(false);
  const coordinates = jest.spyOn(editor.view, 'coordsAtPos').mockReturnValue(new DOMRect());
  try {
    const second = editor.view.posAtDOM(dom.querySelectorAll('.editor-media-image')[1], 0);
    act(() => {
      editor.commands.setTextSelection(second);
      editor.view.focus();
    });
    expect(screen.queryByRole('button', { name: 'Edit image details' })).not.toBeInTheDocument();
    fireEvent.keyDown(dom, { key: 'ArrowRight', keyCode: 39 });
    expect(editor.state.selection).toBeInstanceOf(NodeSelection);
    expect(editor.state.selection.from).toBe(second);
    expect(screen.getByRole('status')).toHaveTextContent('Press Enter to edit details');
    const before = editor.getJSON();
    expect(fireEvent.keyDown(dom, { key: 'Enter', keyCode: 13 })).toBe(false);
    expect(screen.getByLabelText('Alternative text')).toHaveValue('Second');
    expect(screen.getByLabelText('Alternative text')).toHaveFocus();
    fireEvent.click(screen.getByRole('button', { name: 'Cancel' }));
    await waitFor(() => expect(dom).toHaveFocus());
    expect(editor.state.selection).toBeInstanceOf(NodeSelection);
    expect(editor.state.selection.from).toBe(second);
    expect(editor.getJSON()).toEqual(before);

    fireEvent.keyDown(dom, { key: 'Tab', keyCode: 9 });
    const action = screen.getByRole('button', { name: 'Edit image details' });
    expect(action).toHaveFocus();
    fireEvent.click(action);
    fireEvent.change(screen.getByLabelText('Alternative text'), { target: { value: 'Revised second' } });
    fireEvent.click(screen.getByRole('button', { name: 'Apply changes' }));
    await waitFor(() => expect(dom).toHaveFocus());
    expect(editor.state.selection).toBeInstanceOf(NodeSelection);
    expect(editor.state.selection.from).toBe(second);
    expect(imageSnapshot(editor.state.doc).map(image => image.alt)).toEqual(['First', 'Revised second']);
  } finally {
    coordinates.mockRestore();
    lineBoundary.mockRestore();
    view.unmount();
    editor.destroy();
    dom.remove();
  }
});

it('leaves Enter to the editor when a managed image is unselected or editing is disabled', () => {
  const editor = makeEditor(`Before ![Figure](${src} "${title}")`);
  const view = render(<ImageDetailsGestures editor={editor} disabled={false} />);
  try {
    const dom = editor.view.dom;
    fireEvent.keyDown(dom, { key: 'Enter', keyCode: 13 });
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    act(() => { editor.commands.setNodeSelection(editor.view.posAtDOM(dom.querySelector('.editor-media-image')!, 0)); });
    expect(screen.getByRole('button', { name: 'Edit image details' })).toBeInTheDocument();
    view.rerender(<ImageDetailsGestures editor={editor} disabled />);
    fireEvent.keyDown(dom, { key: 'Enter', keyCode: 13 });
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Edit image details' })).not.toBeInTheDocument();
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
