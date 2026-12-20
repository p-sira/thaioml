import '@testing-library/jest-dom';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import SignaturePad from '@/app/studio/certificates/signature/SignaturePad';
import { saveSignature } from '@/app/studio/certificates/actions';

const mockRefresh = jest.fn();
jest.mock('next/navigation', () => ({ useRouter: () => ({ refresh: mockRefresh }) }));
jest.mock('@/app/studio/certificates/actions', () => ({ saveSignature: jest.fn() }));

function pointer(element: SVGSVGElement, event: string, x: number, y: number) {
  const input = new MouseEvent(event, { bubbles: true, button: 0, clientX: x, clientY: y });
  Object.defineProperty(input, 'pointerId', { value: 1 });
  fireEvent(element, input);
}

test('draws in the pad and saves normalized strokes through the authenticated action', async () => {
  jest.mocked(saveSignature).mockResolvedValue({ data: true });
  render(<SignaturePad saved={null} />);
  const pad = screen.getByRole('img', { name: 'Handwritten signature drawing area' }) as unknown as SVGSVGElement;
  pad.setPointerCapture = jest.fn();
  jest.spyOn(pad, 'getBoundingClientRect').mockReturnValue(new DOMRect(0, 0, 240, 75));
  const save = screen.getByRole('button', { name: 'Save signature' });
  expect(save).toBeDisabled();
  pointer(pad, 'pointerdown', 10, 20);
  pointer(pad, 'pointermove', 50, 30);
  pointer(pad, 'pointerup', 60, 30);
  expect(pad.querySelector('g path')).toHaveAttribute('d', 'M20 40 L100 60 L120 60');
  fireEvent.click(save);
  await waitFor(() => expect(saveSignature).toHaveBeenCalledWith([[[20, 40], [100, 60], [120, 60]]], null));
  await waitFor(() => expect(mockRefresh).toHaveBeenCalled());
});

test('saves the selected crop instead of the original image', async () => {
  const png = 'iVBORw0KGgoAAAANSUhEUgAAAAIAAAABCAYAAAD0In+KAAAADklEQVR4nGNgYGD4DwIADvoE/EWwHYsAAAAASUVORK5CYII=';
  const drawImage = jest.fn();
  const context = jest.spyOn(HTMLCanvasElement.prototype, 'getContext')
    .mockReturnValue({ drawImage } as unknown as CanvasRenderingContext2D);
  const encode = jest.spyOn(HTMLCanvasElement.prototype, 'toDataURL').mockReturnValue(`data:image/png;base64,${png}`);
  const revoke = jest.fn();
  Object.assign(URL, { createObjectURL: () => 'blob:signature', revokeObjectURL: revoke });
  jest.mocked(saveSignature).mockResolvedValue({ data: true });
  try {
    render(<SignaturePad saved={null} />);
    fireEvent.click(screen.getByRole('button', { name: 'Attach image' }));
    fireEvent.change(screen.getByLabelText('Signature image'), {
      target: { files: [new File(['original'], 'signature.jpg', { type: 'image/jpeg' })] },
    });
    const original = screen.getByRole('img', { name: 'Original signature image' });
    Object.defineProperties(original, { naturalWidth: { value: 800 }, naturalHeight: { value: 400 } });
    fireEvent.load(original);
    fireEvent.change(screen.getByLabelText('Left edge'), { target: { value: '25' } });
    fireEvent.change(screen.getByLabelText('Bottom edge'), { target: { value: '50' } });
    fireEvent.click(screen.getByRole('button', { name: 'Use crop' }));
    expect(drawImage).toHaveBeenCalledWith(original, 200, 0, 600, 200, 0, 0, 450, 150);
    expect(revoke).toHaveBeenCalledWith('blob:signature');
    expect(screen.getByRole('img', { name: 'Cropped signature' })).toHaveAttribute('src', `data:image/png;base64,${png}`);
    fireEvent.click(screen.getByRole('button', { name: 'Save signature' }));
    await waitFor(() => expect(saveSignature).toHaveBeenLastCalledWith({ png }, null));
  } finally {
    context.mockRestore();
    encode.mockRestore();
    Reflect.deleteProperty(URL, 'createObjectURL');
    Reflect.deleteProperty(URL, 'revokeObjectURL');
  }
});
