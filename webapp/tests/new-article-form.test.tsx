import '@testing-library/jest-dom';
import { fireEvent, render, screen } from '@testing-library/react';
import { getSnomedSuggestion } from '@/app/actions/medical';
import NewArticleForm from '@/app/studio/NewArticleForm';

jest.mock('@/app/actions/medical', () => ({ getSnomedSuggestion: jest.fn() }));

const makeTab = () => ({ opener: window, closed: false, close: jest.fn(), location: { replace: jest.fn() } });
let tab: ReturnType<typeof makeTab>;
beforeEach(() => {
  jest.mocked(getSnomedSuggestion).mockClear();
  tab = makeTab();
  jest.spyOn(window, 'open').mockReturnValue(tab as unknown as Window);
});
afterEach(() => jest.restoreAllMocks());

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
  expect(tab.location.replace).not.toHaveBeenCalled();
  expect(tab.close).toHaveBeenCalled();
  const selectedTab = makeTab();
  jest.mocked(window.open).mockReturnValue(selectedTab as unknown as Window);
  fireEvent.click(second);
  expect(selectedTab.location.replace).toHaveBeenCalledWith('/studio/editorial/dermatomyositis-456?title=Dermatomyositis&snomed_id=456');
  expect(selectedTab.opener).toBeNull();
  expect(screen.queryByRole('dialog', { name: 'Create New Article' })).not.toBeInTheDocument();
});

it('opens the tab synchronously and navigates it after a single match', async () => {
  jest.mocked(getSnomedSuggestion).mockResolvedValue({ candidates: [{ id: '123', term: 'Diabetes mellitus', fsn: 'Diabetes mellitus (disorder)' }] });
  render(<NewArticleForm />);
  fireEvent.click(screen.getByRole('button', { name: 'New Article' }));
  fireEvent.change(screen.getByLabelText('Article Title'), { target: { value: 'Diabetes' } });
  fireEvent.click(screen.getByRole('button', { name: 'Create & Edit' }));
  expect(window.open).toHaveBeenCalledWith('', '_blank');
  expect(tab.location.replace).not.toHaveBeenCalled();
  await screen.findByRole('button', { name: 'New Article' });
  expect(tab.location.replace).toHaveBeenCalledWith('/studio/editorial/diabetes-mellitus-123?title=Diabetes&snomed_id=123');
  expect(tab.close).not.toHaveBeenCalled();
});

it('offers the resolved concept again when the browser blocks the tab', async () => {
  jest.mocked(window.open).mockReturnValueOnce(null);
  jest.mocked(getSnomedSuggestion).mockResolvedValue({ candidates: [{ id: '123', term: 'Diabetes mellitus', fsn: 'Diabetes mellitus (disorder)' }] });
  render(<NewArticleForm />);
  fireEvent.click(screen.getByRole('button', { name: 'New Article' }));
  fireEvent.change(screen.getByLabelText('Article Title'), { target: { value: 'Diabetes' } });
  fireEvent.click(screen.getByRole('button', { name: 'Create & Edit' }));
  expect(await screen.findByRole('alertdialog')).toHaveTextContent('The browser blocked or closed the article tab');
  fireEvent.click(screen.getByRole('button', { name: 'OK' }));
  fireEvent.click(screen.getByRole('button', { name: /Diabetes mellitus \(disorder\)/ }));
  expect(tab.location.replace).toHaveBeenCalledWith('/studio/editorial/diabetes-mellitus-123?title=Diabetes&snomed_id=123');
  expect(getSnomedSuggestion).toHaveBeenCalledTimes(1);
});

it('shows a custom error dialog and preserves the entered title for retry', async () => {
  jest.mocked(getSnomedSuggestion).mockResolvedValue({ candidates: [] });
  render(<NewArticleForm />);
  fireEvent.click(screen.getByRole('button', { name: 'New Article' }));
  fireEvent.change(screen.getByLabelText('Article Title'), { target: { value: 'Unknown term' } });
  fireEvent.click(screen.getByRole('button', { name: 'Create & Edit' }));
  expect(await screen.findByRole('alertdialog', { name: 'Unable to create article' })).toHaveTextContent('Failed to find a confident SNOMED CT concept');
  expect(tab.location.replace).not.toHaveBeenCalled();
  expect(tab.close).toHaveBeenCalled();
  fireEvent.click(screen.getByRole('button', { name: 'OK' }));
  expect(screen.getByRole('dialog', { name: 'Create New Article' })).toBeInTheDocument();
  expect(screen.getByLabelText('Article Title')).toHaveValue('Unknown term');
  expect(screen.getByRole('button', { name: 'Create & Edit' })).toBeEnabled();
});
