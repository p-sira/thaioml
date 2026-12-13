import '@testing-library/jest-dom';
import { render, screen } from '@testing-library/react';
import { unified } from 'unified';
import remarkParse from 'remark-parse';
import remarkGfm from 'remark-gfm';
import remarkRehype from 'remark-rehype';
import { flexiTableHandlers } from '@motolab/remark-flexi-table';
import ArticlePreview from '@/components/cms/ArticlePreview';
import { remarkArticleTables } from '@/lib/remark-article-tables';

const processor = unified().use(remarkParse).use(remarkGfm).use(remarkArticleTables)
  .use(remarkRehype, { handlers: flexiTableHandlers() });

const markdown = [
  '| A | B | C |',
  '| --- | :---: | ---: |',
  '| Combined || Right |',
  '| ^^ || Below |',
  '| a \\| b |  | `x\\|y` |',
  '',
  '~~Deleted~~ https://example.org',
  '',
  '- [x] Done',
  '',
  'Footnote[^1]',
  '',
  '[^1]: Explanation',
].join('\n');

it('renders the native table grid with spans and preserves the other GFM constructs', () => {
  const tree = processor.runSync(processor.parse(markdown));
  const output = JSON.stringify(tree);
  expect(output).toContain('"colSpan":2,"rowSpan":2');
  expect(output).toContain('"value":"a | b"');
  expect(output).toContain('"value":"x|y"');
  expect(output).toContain('"tagName":"del"');
  expect(output).toContain('"href":"https://example.org"');
  expect(output).toContain('"checked":true');
  expect(output).toContain('"dataFootnoteRef":true');
});

it('renders merged cells, alignment, escaped pipes, citations and terminology in Studio', () => {
  const { container } = render(<ArticlePreview body={markdown.replace('Combined', 'Combined [@study]<br>[Term](snomed:999999999999)')} metadata={{ references: [{ id: 'study', text: 'Source text.' }] }} filePath="articles/test.md" />);
  const table = screen.getByRole('table');
  const combined = screen.getByRole('cell', { name: /Combined/ });
  expect(combined).toHaveAttribute('colspan', '2');
  expect(combined).toHaveAttribute('rowspan', '2');
  expect(combined.querySelector('br')).toBeInTheDocument();
  expect(screen.getByRole('link', { name: 'Reference 1' })).toHaveAttribute('href', '#reference-study');
  expect(screen.getByRole('link', { name: 'Term' })).toHaveAttribute('href', '/stub/999999999999');
  expect(table.querySelectorAll('tbody tr')[1].children).toHaveLength(1);
  expect(table.querySelectorAll('tbody tr')[2].children).toHaveLength(3);
  expect(screen.getByRole('cell', { name: 'a | b' })).toBeInTheDocument();
  expect(screen.getByRole('cell', { name: 'x|y' })).toHaveStyle({ textAlign: 'right' });
  expect(container.querySelector('li#reference-study')).toHaveTextContent('Source text.');
});

it('keeps ordinary empty cells and ignores arbitrary raw HTML in preview', () => {
  const { container } = render(<ArticlePreview body={'A | B\n--- | ---\n^ |   \n<span>text</span> | <br onclick="alert(1)">'} metadata={{}} filePath="articles/test.md" />);
  const table = screen.getByRole('table');
  expect(screen.getByRole('cell', { name: '^' })).toBeInTheDocument();
  expect(table.querySelectorAll('tbody tr')[0].children).toHaveLength(2);
  expect(table.querySelector('tbody span')).toBeNull();
  expect(table.querySelector('tbody br')).toBeNull();
  expect(container.querySelector('[onclick]')).toBeNull();
});
