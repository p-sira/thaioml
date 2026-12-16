import '@testing-library/jest-dom';
import { act, fireEvent, render, screen, within } from '@testing-library/react';
import ArticleImage from '@/components/ArticleImage';
import { formatImageAttribution } from '@/lib/image-attribution';
import { figureTimeoutMs, watchFigureImage, wrapFigureImage } from '@/lib/figure-loading';

const src = '/media/test/' + 'a'.repeat(64) + '.png';
const title = formatImageAttribution({ caption: 'Diffuse opacities', creator: 'Original creator', source: 'https://example.org/figure', license: 'CC BY-NC 4.0', notes: 'Metadata removed' });

it('holds a placeholder until a figure loads or falls back to its alternative text', () => {
  jest.useFakeTimers();
  try {
    const { container, rerender } = render(<ArticleImage src={src} alt="Diffuse opacities in both lungs" size="medium" />);
    const frame = () => container.querySelector('.article-image-frame');
    const img = () => screen.getByRole('img');
    expect(frame()).toHaveAttribute('data-image-state', 'loading');
    act(() => { jest.advanceTimersByTime(figureTimeoutMs); });
    expect(frame()).toHaveAttribute('data-image-state', 'failed');
    expect(frame()?.querySelector('.article-image-fallback')).toHaveTextContent('Diffuse opacities in both lungs');
    fireEvent.load(img());
    expect(frame()).toHaveAttribute('data-image-state', 'loaded');
    rerender(<ArticleImage src={src + '?revision=2'} alt="Revised figure" size="medium" />);
    expect(frame()).toHaveAttribute('data-image-state', 'loading');
    fireEvent.error(img());
    expect(frame()).toHaveAttribute('data-image-state', 'failed');
    expect(frame()?.querySelector('.article-image-fallback')).toHaveTextContent('Revised figure');
  } finally { jest.useRealTimers(); }
});

it('does not time out lazy figures before they enter the viewport', () => {
  jest.useFakeTimers();
  const originalObserver = global.IntersectionObserver;
  let intersect!: IntersectionObserverCallback;
  const observer = { observe: jest.fn(), disconnect: jest.fn() } as unknown as IntersectionObserver;
  global.IntersectionObserver = jest.fn(callback => { intersect = callback; return observer; });
  const image = document.createElement('img');
  image.loading = 'lazy';
  image.src = src;
  const frame = wrapFigureImage(image);
  const cleanup = watchFigureImage(frame);
  try {
    jest.advanceTimersByTime(figureTimeoutMs * 2);
    expect(frame).toHaveAttribute('data-image-state', 'loading');
    intersect([{ isIntersecting: true } as IntersectionObserverEntry], observer);
    jest.advanceTimersByTime(figureTimeoutMs);
    expect(frame).toHaveAttribute('data-image-state', 'failed');
  } finally {
    cleanup();
    global.IntersectionObserver = originalObserver;
    jest.useRealTimers();
  }
});

it('displays the clinical caption and opens an accessible enlarged image with complete attribution', () => {
  const { container } = render(<ArticleImage src={src} alt="Radiograph" title={title} size="medium" />);
  expect(container.querySelector('.article-media-caption')).toHaveTextContent('Diffuse opacities');
  expect(container.querySelector('.article-media-caption')).not.toHaveTextContent('Original creator');
  expect(container.querySelector('.article-media-print-credits')).toHaveTextContent('CC BY-NC 4.0');
  expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
  expect(screen.getAllByRole('button')).toHaveLength(1);
  expect(screen.queryByText('Enlarge · Image credits')).not.toBeInTheDocument();
  fireEvent.click(screen.getByRole('button', { name: /Enlarge image and view credits/ }));
  const dialog = screen.getByRole('dialog', { name: 'Image details' });
  expect(within(dialog).getByRole('img', { name: 'Radiograph' })).toHaveAttribute('src', src);
  expect(within(dialog).getByText('Original creator')).toBeInTheDocument();
  expect(within(dialog).getByRole('link', { name: 'https://example.org/figure' })).toHaveAttribute('href', 'https://example.org/figure');
  expect(within(dialog).getByRole('link', { name: 'CC BY-NC 4.0' })).toHaveAttribute('href', 'https://creativecommons.org/licenses/by-nc/4.0/');
  expect(within(dialog).getByText('Metadata removed')).toBeInTheDocument();
  expect(within(dialog).getByRole('link', { name: 'Open original image' })).toHaveAttribute('href', src);
  fireEvent.keyDown(document.activeElement!, { key: 'Escape' });
  expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
});

it('preserves the full legacy caption where separating the clinical content would require editorial judgment', () => {
  const legacy = 'Clinical caption. Creator; source; Public domain.';
  const { container } = render(<ArticleImage src={src} alt="Radiograph" title={legacy} size="small" />);
  expect(container.querySelector('.article-media-caption')).toHaveTextContent(legacy);
  fireEvent.click(screen.getByRole('button', { name: /Enlarge image and view credits/ }));
  expect(within(screen.getByRole('dialog')).getByText(legacy)).toBeInTheDocument();
});

it('links multiple credited source pages without including surrounding punctuation', () => {
  const source = 'Flickr (https://example.org/original), archived at https://example.org/figure_(123).jpg';
  render(<ArticleImage src={src} alt="Radiograph" title={formatImageAttribution({ caption: 'Clinical finding', creator: 'Author', source, license: 'CC BY 4.0', notes: '' })} size="large" />);
  fireEvent.click(screen.getByRole('button', { name: /Enlarge image and view credits/ }));
  const dialog = screen.getByRole('dialog');
  expect(within(dialog).getByRole('link', { name: 'https://example.org/original' })).toHaveAttribute('href', 'https://example.org/original');
  expect(within(dialog).getByRole('link', { name: 'https://example.org/figure_(123).jpg' })).toHaveAttribute('href', 'https://example.org/figure_(123).jpg');
});
