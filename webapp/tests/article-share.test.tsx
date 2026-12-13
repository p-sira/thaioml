import '@testing-library/jest-dom';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import ShareLink from '@/components/ShareLink';

const url = new URL('/articles/gram-stain/', window.location.origin).href;

describe('Article sharing', () => {
  const shareDescriptor = Object.getOwnPropertyDescriptor(navigator, 'share');
  const clipboardDescriptor = Object.getOwnPropertyDescriptor(navigator, 'clipboard');

  afterEach(() => {
    for (const [key, descriptor] of [['share', shareDescriptor], ['clipboard', clipboardDescriptor]] as const) {
      if (descriptor) Object.defineProperty(navigator, key, descriptor);
      else Reflect.deleteProperty(navigator, key);
    }
  });

  function renderShare(share: unknown, writeText: unknown) {
    Object.defineProperty(navigator, 'share', { configurable: true, value: share });
    Object.defineProperty(navigator, 'clipboard', { configurable: true, value: { writeText } });
    render(<ShareLink title="Gram stain" path="/articles/gram-stain/" />);
    fireEvent.click(screen.getByRole('button', { name: 'Share article' }));
  }

  it('shares the public article URL and title through the native share menu', async () => {
    const share = jest.fn().mockResolvedValue(undefined);
    const writeText = jest.fn();
    renderShare(share, writeText);
    await waitFor(() => expect(share).toHaveBeenCalledWith({ title: 'Gram stain', url }));
    expect(writeText).not.toHaveBeenCalled();
  });

  it('copies the URL when native sharing is unavailable', async () => {
    const writeText = jest.fn().mockResolvedValue(undefined);
    renderShare(undefined, writeText);
    expect(await screen.findByText('Link copied')).toBeInTheDocument();
    expect(writeText).toHaveBeenCalledWith(url);
  });

  it('offers a selectable URL if sharing and clipboard access fail', async () => {
    renderShare(jest.fn().mockRejectedValue(new Error('Unavailable')), jest.fn().mockRejectedValue(new Error('Denied')));
    expect(await screen.findByRole('textbox', { name: 'Article link' })).toHaveValue(url);
  });

  it('does not copy the link if native sharing is cancelled', async () => {
    const share = jest.fn().mockRejectedValue(new DOMException('Cancelled', 'AbortError'));
    const writeText = jest.fn();
    renderShare(share, writeText);
    await waitFor(() => expect(share).toHaveBeenCalled());
    expect(writeText).not.toHaveBeenCalled();
  });

  it('copies a section link with its heading fragment without opening native share', async () => {
    const share = jest.fn();
    const writeText = jest.fn().mockResolvedValue(undefined);
    Object.defineProperty(navigator, 'share', { configurable: true, value: share });
    Object.defineProperty(navigator, 'clipboard', { configurable: true, value: { writeText } });
    render(<ShareLink title="Gram stain" path="/articles/gram-stain/#interpretation" mode="section" />);
    fireEvent.click(screen.getByRole('button', { name: 'Copy section link' }));
    expect(await screen.findByText('Link copied')).toBeInTheDocument();
    expect(writeText).toHaveBeenCalledWith(`${url}#interpretation`);
    expect(share).not.toHaveBeenCalled();
  });

  it('copies the citation with its public article URL', async () => {
    const citation = 'Example Author. Gram stain. ThaiOML [Internet]. Version 2. Updated 2026-12-01';
    const writeText = jest.fn().mockResolvedValue(undefined);
    Object.defineProperty(navigator, 'clipboard', { configurable: true, value: { writeText } });
    render(<ShareLink title="Gram stain" path="/articles/gram-stain/" mode="citation" citation={citation} />);
    fireEvent.click(screen.getByRole('button', { name: 'Copy article citation' }));
    expect(await screen.findByText('Citation copied')).toBeInTheDocument();
    expect(writeText).toHaveBeenCalledWith(`${citation}. Available from: ${url}`);
  });

  it('shares the stable public profile URL using native sharing', async () => {
    const share = jest.fn().mockResolvedValue(undefined);
    Object.defineProperty(navigator, 'share', { configurable: true, value: share });
    render(<ShareLink title="Example Author | ThaiOML" path="/user/user_example" mode="profile" />);
    fireEvent.click(screen.getByRole('button', { name: 'Share profile' }));
    await waitFor(() => expect(share).toHaveBeenCalledWith({ title: 'Example Author | ThaiOML', url: new URL('/user/user_example', window.location.origin).href }));
  });

  it('copies the profile URL when native sharing is unavailable', async () => {
    const writeText = jest.fn().mockResolvedValue(undefined);
    Object.defineProperty(navigator, 'share', { configurable: true, value: undefined });
    Object.defineProperty(navigator, 'clipboard', { configurable: true, value: { writeText } });
    render(<ShareLink title="Example Author" path="/user/user_example" mode="profile" />);
    fireEvent.click(screen.getByRole('button', { name: 'Share profile' }));
    expect(await screen.findByText('Link copied')).toBeInTheDocument();
    expect(writeText).toHaveBeenCalledWith(new URL('/user/user_example', window.location.origin).href);
  });
});
