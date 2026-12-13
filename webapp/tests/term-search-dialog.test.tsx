import '@testing-library/jest-dom';
import { fireEvent, render, screen } from '@testing-library/react';
import { getSnomedSuggestion } from '@/app/actions/medical';
import TermSearchDialog from '@/components/cms/TermSearchDialog';

jest.mock('@/app/actions/medical', () => ({ getSnomedSuggestion: jest.fn() }));

it('requires explicit selection when a term resolves to several distinct concepts', async () => {
  const onInsert = jest.fn();
  jest.mocked(getSnomedSuggestion).mockResolvedValue({
    candidates: [
      { id: '1', term: 'DM', fsn: 'DM (disorder)' },
      { id: '2', term: 'DM', fsn: 'DM (procedure)' },
    ],
  });
  render(<TermSearchDialog onInsert={onInsert} onClose={jest.fn()} />);
  fireEvent.change(screen.getByLabelText('Medical term'), { target: { value: 'DM' } });
  fireEvent.click(screen.getByRole('button', { name: 'Search' }));
  const second = await screen.findByRole('button', { name: /DM \(procedure\)/ });
  const insert = screen.getByRole('button', { name: 'Insert term' });
  expect(insert).toBeDisabled();
  expect(onInsert).not.toHaveBeenCalled();
  fireEvent.click(second);
  expect(insert).toBeEnabled();
  fireEvent.click(insert);
  expect(onInsert).toHaveBeenCalledWith('2', 'DM');
  fireEvent.change(screen.getByLabelText('Medical term'), { target: { value: 'Other' } });
  expect(insert).toBeDisabled();
});
