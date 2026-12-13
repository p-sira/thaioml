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
  expect(mockPush).toHaveBeenCalledWith('/studio/editorial/dermatomyositis-456.md?title=Dermatomyositis&snomed_id=456');
});
