import '@testing-library/jest-dom';
import { fireEvent, render, screen, within } from '@testing-library/react';
import { getSnomedSuggestion } from '@/app/actions/medical';
import TermSearchDialog from '@/components/cms/TermSearchDialog';
import { reloadEvent, reloadMessage } from '@/lib/studio-version';

jest.mock('@/app/actions/medical', () => ({ getSnomedSuggestion: jest.fn() }));

beforeEach(() => jest.mocked(getSnomedSuggestion).mockClear());

it('requires explicit selection when a term resolves to several distinct concepts', async () => {
  const onInsert = jest.fn();
  jest.mocked(getSnomedSuggestion).mockResolvedValue({
    candidates: [
      { id: '1', term: 'DM', fsn: 'DM (disorder)' },
      { id: '2', term: 'DM', fsn: 'DM (procedure)' },
    ],
  });
  render(<TermSearchDialog onInsert={onInsert} onClose={jest.fn()} />);
  fireEvent.change(screen.getByLabelText('Medical term or SNOMED CT ID'), { target: { value: 'DM' } });
  fireEvent.click(screen.getByRole('button', { name: 'Search' }));
  const second = await screen.findByRole('button', { name: /DM \(procedure\)/ });
  expect(within(second).getByText('DM', { exact: true })).toBeVisible();
  expect(getSnomedSuggestion).toHaveBeenLastCalledWith('DM', 'database');
  const insert = screen.getByRole('button', { name: 'Insert term' });
  expect(insert).toBeDisabled();
  expect(onInsert).not.toHaveBeenCalled();
  fireEvent.click(second);
  expect(insert).toBeEnabled();
  fireEvent.click(insert);
  expect(onInsert).toHaveBeenCalledWith('2', 'DM');
  fireEvent.change(screen.getByLabelText('Medical term or SNOMED CT ID'), { target: { value: 'Other' } });
  expect(insert).toBeDisabled();
});

it('does not offer translation after a database search returns no matches', async () => {
  jest.mocked(getSnomedSuggestion).mockResolvedValue({ candidates: [] });
  render(<TermSearchDialog onInsert={jest.fn()} onClose={jest.fn()} />);
  fireEvent.change(screen.getByLabelText('Medical term or SNOMED CT ID'), { target: { value: 'เบาหวาน' } });
  fireEvent.click(screen.getByRole('button', { name: 'Search' }));
  expect(await screen.findByRole('alert')).toHaveTextContent('No matching SNOMED CT concept found.');
  expect(screen.queryByRole('button', { name: 'Translate and search' })).not.toBeInTheDocument();
  expect(getSnomedSuggestion).toHaveBeenCalledTimes(1);
});

it('shows reload instructions and opens the Studio reload prompt when the tab is stale', async () => {
  jest.mocked(getSnomedSuggestion).mockRejectedValue(new Error(reloadMessage));
  const onReload = jest.fn();
  window.addEventListener(reloadEvent, onReload);
  try {
    render(<TermSearchDialog onInsert={jest.fn()} onClose={jest.fn()} />);
    fireEvent.change(screen.getByLabelText('Medical term or SNOMED CT ID'), { target: { value: 'Diabetes' } });
    fireEvent.click(screen.getByRole('button', { name: 'Search' }));
    expect(await screen.findByRole('alert')).toHaveTextContent('Studio has updated.');
    expect(onReload).toHaveBeenCalledTimes(1);
  } finally {
    window.removeEventListener(reloadEvent, onReload);
  }
});
