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
