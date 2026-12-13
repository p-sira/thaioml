import '@testing-library/jest-dom';
import { fireEvent, render, screen } from '@testing-library/react';
import { getSnomedSuggestion } from '@/app/actions/medical';
import NewArticleForm from '@/app/studio/NewArticleForm';

const mockPush = jest.fn();
jest.mock('next/navigation', () => ({ useRouter: () => ({ push: mockPush }) }));
jest.mock('@/app/actions/medical', () => ({ getSnomedSuggestion: jest.fn() }));

it('creates an article only after an ambiguous candidate is selected', async () => {
  jest.mocked(getSnomedSuggestion).mockResolvedValue({
    candidates: [
      { id: '123', term: 'Diabetes mellitus', fsn: 'Diabetes mellitus (disorder)' },
      { id: '456', term: 'Dermatomyositis', fsn: 'Dermatomyositis (disorder)' },
    ],
  });
  render(<NewArticleForm />);
  fireEvent.click(screen.getByRole('button', { name: 'New Article' }));
  fireEvent.change(screen.getByLabelText('Article Title'), { target: { value: 'DM' } });
  fireEvent.click(screen.getByRole('button', { name: 'Create & Edit' }));
  const second = await screen.findByRole('button', { name: /Dermatomyositis \(disorder\)/ });
  expect(mockPush).not.toHaveBeenCalled();
  fireEvent.click(second);
  expect(mockPush).toHaveBeenCalledWith('/studio/editorial/dermatomyositis-456?title=Dermatomyositis&snomed_id=456');
});

it('shows a custom error dialog and preserves the entered title for retry', async () => {
  mockPush.mockClear();
  jest.mocked(getSnomedSuggestion).mockResolvedValue({ candidates: [] });
  render(<NewArticleForm />);
  fireEvent.click(screen.getByRole('button', { name: 'New Article' }));
  fireEvent.change(screen.getByLabelText('Article Title'), { target: { value: 'Unknown term' } });
  fireEvent.click(screen.getByRole('button', { name: 'Create & Edit' }));
  expect(await screen.findByRole('alertdialog', { name: 'Unable to create article' })).toHaveTextContent('Failed to find a confident SNOMED CT concept');
  expect(mockPush).not.toHaveBeenCalled();
  fireEvent.click(screen.getByRole('button', { name: 'OK' }));
  expect(screen.getByRole('dialog', { name: 'Create New Article' })).toBeInTheDocument();
  expect(screen.getByLabelText('Article Title')).toHaveValue('Unknown term');
  expect(screen.getByRole('button', { name: 'Create & Edit' })).toBeEnabled();
});
