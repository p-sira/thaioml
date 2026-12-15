import { fireEvent, render, screen } from '@testing-library/react';
import { EditorView } from '@codemirror/view';
import RawMarkdownEditor from '@/components/cms/RawMarkdownEditor';

describe('Raw Markdown keyboard editing', () => {
  it('indents and outdents with Tab and allows Escape then Tab to leave the editor', () => {
    const onChange = jest.fn();
    render(<RawMarkdownEditor value="- Item" editable onChange={onChange} />);
    const content = screen.getByLabelText('Article Markdown');
    const view = EditorView.findFromDOM(content)!;

    expect(fireEvent.keyDown(content, { key: 'Tab', keyCode: 9 })).toBe(false);
    expect(view.state.doc.toString()).toBe('  - Item');
    expect(onChange).toHaveBeenLastCalledWith('  - Item');
    expect(fireEvent.keyDown(content, { key: 'Tab', keyCode: 9, shiftKey: true })).toBe(false);
    expect(view.state.doc.toString()).toBe('- Item');

    fireEvent.keyDown(content, { key: 'Escape', keyCode: 27 });
    expect(fireEvent.keyDown(content, { key: 'Tab', keyCode: 9 })).toBe(true);
    expect(view.state.doc.toString()).toBe('- Item');
  });

  it('does not intercept Tab or change Markdown when editing is disabled', () => {
    const onChange = jest.fn();
    render(<RawMarkdownEditor value="- Item" editable={false} onChange={onChange} />);
    const content = screen.getByLabelText('Article Markdown');

    expect(fireEvent.keyDown(content, { key: 'Tab', keyCode: 9 })).toBe(true);
    expect(EditorView.findFromDOM(content)!.state.doc.toString()).toBe('- Item');
    expect(onChange).not.toHaveBeenCalled();
  });
});
