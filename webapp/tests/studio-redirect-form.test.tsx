import '@testing-library/jest-dom';
import { fireEvent, render, screen, within } from '@testing-library/react';
import { getSnomedLabels } from '@/app/actions/medical';
import RedirectForm from '@/app/studio/redirects/RedirectForm';
import { saveRedirects } from '@/app/studio/redirects/actions';

jest.mock('@/app/studio/redirects/actions', () => ({ saveRedirects: jest.fn() }));
jest.mock('@/app/actions/medical', () => ({ getSnomedLabels: jest.fn() }));

it('stages changes across pages, searches and redirect types and saves the complete registry', async () => {
  const redirects = {
    articles: Array.from({ length: 21 }, (_, index) => ({
      from: `old-${String(index + 1).padStart(2, '0')}`,
      to: 'published',
    })),
    concepts: [{ from: '244261004', to: '7832008' }],
  };
  const revision = 'a'.repeat(40);
  const expected = {
    articles: [...redirects.articles.slice(0, 20), { from: 'old-21', to: 'published#section' }],
    concepts: [
      { from: '244261004', to: '7832008' },
      { from: '9040008', to: '71854001', fromTerm: 'Ascending colon', toTerm: 'Colon' },
    ],
  };
  jest.mocked(saveRedirects).mockResolvedValue({ data: { redirects: expected, revision: 'b'.repeat(40) } });
  render(<RedirectForm redirects={redirects} revision={revision} />);

  expect(screen.getAllByRole('row')).toHaveLength(21);
  expect(screen.queryByRole('button', { name: 'Edit old-21' })).not.toBeInTheDocument();
  fireEvent.click(screen.getByRole('button', { name: 'Next' }));
  fireEvent.click(screen.getByRole('button', { name: 'Edit old-21' }));
  let dialog = within(screen.getByRole('dialog'));
  fireEvent.change(dialog.getByLabelText('Destination article slug'), { target: { value: 'published#section' } });
  fireEvent.click(dialog.getByRole('button', { name: 'Apply changes' }));

  const search = screen.getByRole('searchbox');
  fireEvent.change(search, { target: { value: 'PUBLISHED#SECTION' } });
  expect(screen.getAllByRole('row')).toHaveLength(2);
  expect(screen.getByRole('cell', { name: 'old-21' })).toBeInTheDocument();

  fireEvent.click(screen.getByRole('button', { name: 'SNOMED CT aliases (1)' }));
  expect(screen.getByText('No matching redirects.')).toBeInTheDocument();
  fireEvent.click(screen.getByRole('button', { name: 'Add SNOMED CT alias' }));
  dialog = within(screen.getByRole('dialog'));
  fireEvent.change(dialog.getByLabelText('Source SNOMED CT ID'), { target: { value: '9040008' } });
  fireEvent.change(dialog.getByLabelText('Destination SNOMED CT ID'), { target: { value: '71854001' } });
  fireEvent.change(dialog.getByLabelText('Source term'), { target: { value: 'Ascending colon' } });
  fireEvent.change(dialog.getByLabelText('Destination term'), { target: { value: 'Colon' } });
  fireEvent.click(dialog.getByRole('button', { name: 'Add redirect' }));

  expect(saveRedirects).not.toHaveBeenCalled();
  fireEvent.click(screen.getByRole('button', { name: 'Save redirects' }));
  expect(await screen.findByText(/Saved\. Public redirects/)).toBeInTheDocument();
  expect(saveRedirects).toHaveBeenCalledWith(expected, revision);
});

it('reads saved terms without a lookup and fills a missing term only on request', async () => {
  jest.mocked(getSnomedLabels).mockClear().mockResolvedValue({ '999999': 'New destination' });
  render(<RedirectForm redirects={{
    articles: [],
    concepts: [{
      from: '123456',
      to: '654321#section',
      fromTerm: 'Source concept (finding)',
      toTerm: 'Destination concept (disorder)',
    }, { from: '999999', to: '654321' }],
  }} revision={null} />);

  fireEvent.click(screen.getByRole('button', { name: 'SNOMED CT aliases (2)' }));
  const row = within(screen.getByRole('row', { name: /^123456\b/ }));
  expect(row.getByText('Source concept (finding)')).toBeInTheDocument();
  expect(row.getByText('654321#section')).toBeInTheDocument();
  expect(row.getByText('Destination concept (disorder)')).toBeInTheDocument();
  expect(screen.getAllByText('No saved term')).toHaveLength(2);
  expect(getSnomedLabels).not.toHaveBeenCalled();

  const search = screen.getByRole('searchbox');
  for (const value of ['  SOURCE CONCEPT  ', 'Destination CONCEPT', '123456']) {
    fireEvent.change(search, { target: { value } });
    expect(screen.getByRole('button', { name: 'Edit 123456' })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Edit 999999' })).not.toBeInTheDocument();
  }
  expect(getSnomedLabels).not.toHaveBeenCalled();

  fireEvent.click(row.getByRole('button', { name: 'Edit 123456' }));
  const dialog = within(screen.getByRole('dialog'));
  const destination = dialog.getByLabelText('Destination SNOMED CT ID');
  const term = dialog.getByLabelText('Destination term');
  expect(term).toHaveValue('Destination concept (disorder)');
  fireEvent.change(destination, { target: { value: '654321#another-section' } });
  expect(term).toHaveValue('Destination concept (disorder)');
  fireEvent.change(destination, { target: { value: '999999#another-section' } });
  expect(term).toHaveValue('');
  expect(getSnomedLabels).not.toHaveBeenCalled();
  fireEvent.click(dialog.getByRole('button', { name: 'Look up missing terms' }));
  expect(await dialog.findByDisplayValue('New destination')).toBe(term);
  expect(getSnomedLabels).toHaveBeenCalledTimes(1);
  expect(getSnomedLabels).toHaveBeenCalledWith(['999999']);
});
