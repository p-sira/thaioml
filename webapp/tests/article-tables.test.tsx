import '@testing-library/jest-dom';
import { render, screen } from '@testing-library/react';
import { unified } from 'unified';
import remarkParse from 'remark-parse';
import remarkGfm from 'remark-gfm';
import remarkRehype from 'remark-rehype';
import { flexiTableHandlers } from '@motolab/remark-flexi-table';
import ArticlePreview from '@/components/cms/ArticlePreview';
import { remarkArticleTables } from '@/lib/remark-article-tables';
import { articleInfoMarkdown } from '@/lib/article-info';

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

it('renders headerless grids without a header row in the compiler and preview', () => {
  const body = '| :--- | ---: |\n| **RUQ**<br>Liver | LUQ |\n| RLQ | LLQ |';
  const output = JSON.stringify(processor.runSync(processor.parse(body)));
  expect(output).not.toContain('"tagName":"thead"');
  expect(output).not.toContain('"tagName":"th"');
  render(<ArticlePreview body={body} metadata={{ snomed_links: { Liver: { target: '10200004 | Liver', matchCase: false } } }} filePath="articles/test.md" />);
  const table = screen.getByRole('table');
  expect(table.querySelectorAll('tr')).toHaveLength(2);
  expect(table.querySelectorAll('td')).toHaveLength(4);
  expect(table.querySelector('thead, th')).toBeNull();
  expect(screen.getByRole('link', { name: 'Liver' })).toHaveAttribute('href', '/stub/10200004');
  expect(screen.getByRole('cell', { name: 'LUQ' })).toHaveStyle({ textAlign: 'right' });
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

it('restores theme marks in Studio Preview without trusting raw HTML attributes', () => {
  const body = [
    '<mark data-highlight="emerald" class="untrusted">**Important** [term](snomed:999999999999)</mark>',
    '<mark data-highlight="sky"><span data-text-color="red">Nested</span></mark>',
    '<mark data-comment-id="comment_test">Review</mark> <mark data-highlight="rose" onclick="alert(1)">Unsafe</mark>',
    '<mark data-highlight="invalid">Unknown</mark> `<mark>`',
    '',
    '| A | B |',
    '| --- | --- |',
    '| <mark data-highlight="purple">Cell</mark> | <mark>Default</mark> |',
  ].join('\n');
  const { container } = render(<ArticlePreview body={body} metadata={{}} filePath="articles/test.md" />);
  const important = screen.getByText('Important').closest('mark');
  expect(important).toHaveClass('theme-highlight', 'theme-highlight-emerald');
  expect(important).not.toHaveClass('untrusted');
  expect(important?.querySelector('strong')).toBeInTheDocument();
  expect(important?.querySelector('a')).toHaveAttribute('href', '/stub/999999999999');
  expect(screen.getByText('Nested')).toHaveClass('theme-text-red');
  expect(screen.getByText('Nested').closest('mark')).toHaveClass('theme-highlight-sky');
  expect(screen.getByText('Cell')).toHaveClass('theme-highlight-purple');
  expect(screen.getByText('Default')).toHaveClass('theme-highlight-amber');
  expect(container.querySelectorAll('mark')).toHaveLength(4);
  expect(container.querySelector('[onclick], [data-comment-id]')).toBeNull();
});

it('renders only recognized information markers and decodes explanations as plain text', () => {
  const explanation = 'Local "policy" & <limits> | apply.';
  const body = 'Claim ' + articleInfoMarkdown('institution-dependent', explanation) + ' [@source].\n\n' +
    '| Context |\n| --- |\n| ' + articleInfoMarkdown('additional-information', 'More context.') + ' ' +
    articleInfoMarkdown('information', 'New context.') + ' ' + articleInfoMarkdown('mnemonic', 'ตา\nไต | ประสาท') + ' |\n\n' +
    '<span data-article-info="unknown" data-info-text="Invalid">i</span> ' +
    '<span data-article-info="institution-dependent" data-info-text="Invalid" onclick="alert(1)">i</span>';
  const { container } = render(<ArticlePreview body={body} metadata={{ references: [{ id: 'source', text: 'Evidence.' }] }} filePath="articles/test.md" />);
  const information = screen.getAllByRole('button', { name: 'Information' });
  expect(information.map(marker => marker.getAttribute('data-info-text'))).toEqual([explanation, 'More context.', 'New context.']);
  expect(information.every(marker => marker.textContent === 'i')).toBe(true);
  const mnemonic = screen.getByRole('button', { name: 'Mnemonic' });
  expect(mnemonic).toHaveTextContent('⚡');
  expect(mnemonic).toHaveAttribute('data-info-text', 'ตา\nไต | ประสาท');
  expect(container.querySelectorAll('button[data-article-info]')).toHaveLength(4);
  expect(container.querySelector('[onclick]')).toBeNull();
  expect(screen.getByRole('link', { name: 'Reference 1' })).toBeInTheDocument();
});
