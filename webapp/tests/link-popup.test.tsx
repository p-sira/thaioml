import '@testing-library/jest-dom';
import { render, screen, fireEvent } from '@testing-library/react';
import { Editor } from '@tiptap/react';
import LinkHoverPopup from '@/components/cms/LinkHoverPopup';
import LinkDialog from '@/components/cms/LinkDialog';

jest.mock('@/app/actions/medical', () => ({ getSnomedSuggestion: jest.fn() }));

describe('Custom Link Popup and Dialog Components', () => {
  it('renders LinkDialog modal with custom theme styling and saves input URL', () => {
    const handleSave = jest.fn();
    const handleRemove = jest.fn();
    const handleClose = jest.fn();

    render(
      <LinkDialog
        inline={{
          initialUrl: 'https://example.com',
          selectedText: 'Example Guidelines',
          onSave: handleSave,
          onRemove: handleRemove,
          onInsertConcept: jest.fn(),
        }}
        onClose={handleClose}
      />
    );

    // Dialog heading and inputs
    expect(screen.getByRole('dialog', { name: 'Edit Link' })).toBeInTheDocument();
    expect(screen.getByRole('tab', { name: 'External link', selected: true })).toBeInTheDocument();
    expect(screen.getByText(/Example Guidelines/i)).toBeInTheDocument();
    const input = screen.getByRole('textbox', { name: /destination url/i });
    expect(input).toHaveValue('https://example.com');

    // Remove button should be present when initialUrl is provided
    expect(screen.getByRole('button', { name: /remove link/i })).toBeInTheDocument();

    // Edit value and save
    fireEvent.change(input, { target: { value: 'https://new-url.com' } });
    fireEvent.click(screen.getByRole('button', { name: /save changes/i }));

    expect(handleSave).toHaveBeenCalledWith('https://new-url.com');
  });

  it('triggers onRemove from LinkDialog when remove button is clicked', () => {
    const handleSave = jest.fn();
    const handleRemove = jest.fn();
    const handleClose = jest.fn();

    render(
      <LinkDialog
        inline={{
          initialUrl: 'snomed:38341003',
          onSave: handleSave,
          onRemove: handleRemove,
          onInsertConcept: jest.fn(),
        }}
        onClose={handleClose}
      />
    );

    expect(screen.getByRole('tab', { name: 'SNOMED CT', selected: true })).toBeInTheDocument();
    expect(screen.getByText(/Current concept:.*38341003/)).toBeVisible();
    const removeBtn = screen.getByRole('button', { name: /remove link/i });
    fireEvent.click(removeBtn);

    expect(handleRemove).toHaveBeenCalledTimes(1);
  });

  it.each([
    ['https://thaioml.org/test', 'https://thaioml.org/test', 'https://thaioml.org/test'],
    ['/articles/helminths?view=summary#diagnosis', '/articles/helminths?view=summary#diagnosis', '/studio/editorial/helminths?view=summary&linked=1#diagnosis'],
    ['https://example.org/articles/helminths', 'https://example.org/articles/helminths', 'https://example.org/articles/helminths'],
    ['snomed:38341003', '38341003', '/studio/concept/38341003'],
    ['snomed://38341003', '38341003', '/studio/concept/38341003'],
  ])('detects link hover for %s and allows editing or removing', (href, label, destination) => {
    const container = document.createElement('div');
    const anchor = document.createElement('a');
    anchor.href = href;
    anchor.textContent = 'ThaiOML Link';
    container.appendChild(anchor);
    document.body.appendChild(container);

    const mockRun = jest.fn();
    const mockEditor = {
      on: jest.fn(),
      off: jest.fn(),
      view: {
        posAtDOM: jest.fn().mockReturnValue(10),
      },
      state: {
        selection: { from: 10, to: 15 },
        doc: {
          content: { size: 100 },
          resolve: jest.fn().mockReturnValue({
            marks: () => [{ type: { name: 'link' } }],
          }),
        },
      },
      chain: jest.fn(() => ({
        setTextSelection: jest.fn().mockReturnThis(),
        extendMarkRange: jest.fn().mockReturnThis(),
        unsetLink: jest.fn().mockReturnThis(),
        focus: jest.fn().mockReturnThis(),
        run: mockRun,
      })),
    } as unknown as Editor;

    const containerRef = { current: container };
    const handleEdit = jest.fn();

    render(
      <LinkHoverPopup
        editor={mockEditor}
        containerRef={containerRef}
        onEditLink={handleEdit}
        onCorrectMapping={jest.fn()}
        onRemoveMapping={jest.fn()}
        mappingsEditable={true}
        editable={true}
      />
    );

    // Mock anchor rect
    jest.spyOn(anchor, 'getBoundingClientRect').mockReturnValue({
      top: 100,
      bottom: 120,
      left: 50,
      right: 150,
      width: 100,
      height: 20,
      x: 50,
      y: 100,
      toJSON: () => {},
    });
    jest.spyOn(container, 'getBoundingClientRect').mockReturnValue({
      top: 0,
      bottom: 800,
      left: 0,
      right: 1000,
      width: 1000,
      height: 800,
      x: 0,
      y: 0,
      toJSON: () => {},
    });

    // Simulate mouse move over the link anchor
    fireEvent.mouseMove(anchor);

    // Verify popup shows link and action buttons
    expect(screen.getByText(label).closest('a')).toHaveAttribute('href', destination);
    const editBtn = screen.getByTitle('Edit link URL');
    const removeBtn = screen.getByTitle('Remove link');
    expect(editBtn).toBeInTheDocument();
    expect(removeBtn).toBeInTheDocument();

    // Click Edit
    fireEvent.click(editBtn);
    expect(handleEdit).toHaveBeenCalledWith(href, 11);

    // Re-trigger hover and click Remove
    fireEvent.mouseMove(anchor);
    const removeBtn2 = screen.getByTitle('Remove link');
    fireEvent.click(removeBtn2);
    expect(mockRun).toHaveBeenCalled();

    document.body.removeChild(container);
  });
});
