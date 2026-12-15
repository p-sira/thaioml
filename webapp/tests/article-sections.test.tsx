import '@testing-library/jest-dom';
import { fireEvent, render, screen } from '@testing-library/react';
import { unified } from 'unified';
import remarkParse from 'remark-parse';
import remarkRehype from 'remark-rehype';
import { rehypeArticleSections } from '@/lib/rehype-article-sections';
import ArticlePreview from '@/components/cms/ArticlePreview';
import ArticleAbstractPreviews from '@/components/ArticleAbstractPreviews';
import { mediaPath } from '@/lib/article-media';

it('renders managed image display presets with unchanged private asset URLs and captions', () => {
  const src = mediaPath('test', 'a'.repeat(64) + '.png');
  render(<ArticlePreview body={`- ![Small figure](${src}#size=small "First caption")\n- ![Default figure](${src} "Second caption")`} metadata={{}} filePath="editorial/test.md" />);
  for (const [alt, size, caption] of [['Small figure', 'small', 'First caption'], ['Default figure', 'medium', 'Second caption']]) {
    const image = screen.getByRole('img', { name: alt });
    expect(image).toHaveAttribute('src', src);
    expect(image.closest('.article-media')).toHaveAttribute('data-image-size', size);
    expect(image.closest('.article-media')).toHaveTextContent(caption);
  }
});

it('groups consecutive standalone figures without crossing prose, headings or list items', () => {
  const src = mediaPath('test', 'a'.repeat(64) + '.png');
  const figure = (alt: string, size = 'small') => `![${alt}](${src}#size=${size} "Caption ${alt}")`;
  const body = [figure('A'), figure('B') + ' ' + figure('C'), 'Intervening text', figure('D', 'full'),
    '## Next', figure('E'), '- ' + figure('F'), '- ' + figure('G'), 'Prose ' + figure('H'), '![External](https://example.org/image.png)'].join('\n\n');
  const { container } = render(<ArticlePreview body={body} metadata={{}} filePath="editorial/test.md" />);
  const rows = [...container.querySelectorAll('.article-media-row')].map(row => [...row.querySelectorAll('img')].map(img => img.alt));
  expect(rows).toEqual([['A', 'B', 'C'], ['D'], ['E'], ['F'], ['G']]);
  expect(screen.getByRole('img', { name: 'D' }).closest('.article-media')).toHaveAttribute('data-image-size', 'full');
  expect(screen.getByRole('img', { name: 'H' }).closest('.article-media-row')).toBeNull();
  expect(screen.getByText('Caption B')).toBeInTheDocument();
  expect(screen.getByText('Intervening text')).toBeInTheDocument();
});

it('groups article sections by heading level without wrapping the title or unrelated documentation', () => {
  const processor = unified().use(remarkParse).use(remarkRehype).use(rehypeArticleSections);
  const value = '# Title\n\nIntroduction\n\n## First\n\nText\n\n### Nested\n\nMore\n\n## Second\n\nLast';
  const article = processor.runSync(processor.parse(value), { value, path: 'content/docs/articles/test.md' });
  expect(article.children.filter(node => node.type === 'element').map(node => node.tagName)).toEqual(['h1', 'p', 'section', 'section']);
  const first = article.children.find(node => node.type === 'element' && node.tagName === 'section');
  expect(JSON.stringify(first)).toContain('"tagName":"h3"');
  expect(JSON.stringify(first)).not.toContain('"value":"Second"');
  const doc = processor.runSync(processor.parse(value), { value, path: 'content/docs/guidelines/test.md' });
  expect(JSON.stringify(doc)).not.toContain('article-disclosure');
});

it('renders independent native disclosures for nested sections and lists in Studio', () => {
  const { container } = render(<ArticlePreview body={'# Title\n\n## First\n\n- [Parent](https://example.org)\n  - Child\n\n### Nested\n\nContent\n\n## Second\n\nLast'} metadata={{}} filePath="articles/test.md" />);
  const first = screen.getByRole('heading', { name: 'First' }).parentElement!;
  const details = first.querySelector('details')!;
  const nested = screen.getByRole('heading', { name: 'Nested' }).parentElement!;
  expect(details.open).toBe(true);
  expect(details).toContainElement(nested);
  expect(details).not.toContainElement(screen.getByRole('heading', { name: 'Second' }));
  expect(first.querySelector('summary')).toHaveAttribute('aria-label', 'Toggle First');
  const list = container.querySelector('li.article-disclosure')!;
  expect(list.querySelector('details')).not.toContainElement(screen.getByRole('link', { name: 'Parent' }));
  expect(list.querySelector('details')).toHaveAttribute('open');
});

it('reveals nested sections from a contents link and restores collapsed sections after printing', () => {
  const { container } = render(<>
    <a href="#nested">Go to nested</a>
    <ArticleAbstractPreviews>
      <section className="article-section article-disclosure"><h2>Outer</h2><details><summary>Toggle outer</summary>
        <section className="article-section article-disclosure"><h3 id="nested">Nested</h3><details><summary>Toggle nested</summary>Content</details></section>
      </details></section>
      <ul><li className="article-disclosure"><details><summary>Closed list</summary>Teaching content</details></li></ul>
      <details><summary>Contents</summary>Navigation</details>
    </ArticleAbstractPreviews>
  </>);
  const [outer, inner, list, navigation] = container.querySelectorAll('details');
  fireEvent.click(screen.getByRole('link', { name: 'Go to nested' }));
  expect(outer.open).toBe(true);
  expect(inner.open).toBe(true);
  inner.open = false;
  fireEvent(window, new Event('beforeprint'));
  expect(inner.open).toBe(true);
  expect(list.open).toBe(true);
  expect(navigation.open).toBe(false);
  fireEvent(window, new Event('afterprint'));
  expect(outer.open).toBe(true);
  expect(inner.open).toBe(false);
  expect(list.open).toBe(false);
});
