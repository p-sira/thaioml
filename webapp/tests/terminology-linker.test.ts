/** @jest-environment node */
import type { Root } from 'mdast';
import { remarkThaiOMLLinker } from '@/lib/remark-thaioml-linker';
import type { TerminologyLinks } from '@/lib/terminology';

const index = { '123': { id: '123', label: 'Target', article: '/articles/target', references: [] } };
function transform(tree: Root, frontmatter: Record<string, unknown> = {}, mappings?: TerminologyLinks) {
  const run = remarkThaiOMLLinker.call({} as never, index) as (tree: Root, file: unknown) => void;
  let value = '';
  if (mappings) {
    const payload = JSON.stringify(mappings);
    value = '```thaioml-snomed-links\n' + payload + '\n```';
    tree.children.push({ type: 'code', lang: 'thaioml-snomed-links', value: payload, position: {
      start: { line: 1, column: 1, offset: 0 },
      end: { line: 3, column: 4, offset: value.length },
    } });
  }
  run(tree, { value, data: { frontmatter } });
  return JSON.stringify(tree);
}

it('resolves authored protocols and reference links without requiring a mapping', () => {
  const tree: Root = { type: 'root', children: [
    { type: 'heading', depth: 2, children: [{ type: 'link', url: 'snomed:123', children: [{ type: 'text', value: 'Target' }] }] },
    { type: 'paragraph', children: [{ type: 'link', url: 'snomed://456', children: [{ type: 'text', value: 'Missing' }] }] },
    { type: 'definition', identifier: 'term', url: 'snomed:123' },
  ] };
  const output = transform(tree);
  expect(output).toContain('/articles/target');
  expect(output).toContain('/stub/456');
  expect(output).not.toContain('snomed:');
});

it('publishes case-insensitive mappings while retaining visible capitalization and case-sensitive abbreviations', () => {
  const tree: Root = { type: 'root', children: [{ type: 'paragraph', children: [{ type: 'text', value: 'Drug, drug, DRUG, MS, ms, drugs.' }] }] };
  transform(tree, {}, { drug: { target: '123 | Drug', matchCase: false }, MS: '456 | Multiple sclerosis' });
  const paragraph = tree.children[0];
  if (paragraph.type !== 'paragraph') throw new Error('Expected paragraph');
  expect(paragraph.children.filter(child => child.type === 'link').map(link => [link.url, link.children[0]])).toEqual([
    ['/articles/target', { type: 'text', value: 'Drug' }], ['/articles/target', { type: 'text', value: 'drug' }], ['/articles/target', { type: 'text', value: 'DRUG' }], ['/stub/456', { type: 'text', value: 'MS' }],
  ]);
});

it('matches longest phrases and Unicode boundaries while excluding self, headings, code and links', () => {
  const tree: Root = { type: 'root', children: [
    { type: 'heading', depth: 2, children: [{ type: 'text', value: 'Target' }] },
    { type: 'paragraph', children: [
      { type: 'text', value: 'Target disease Target Targets โรคเบาหวาน Self ' },
      { type: 'inlineCode', value: 'Target' },
      { type: 'link', url: '/existing', children: [{ type: 'text', value: 'Target' }] },
    ] },
    { type: 'paragraph', data: { citationGenerated: true } as never, children: [{ type: 'text', value: 'Target' }] },
  ] };
  const output = transform(tree, { snomed_id: '789' }, { Target: '123 | Target', 'Target disease': '456 | Missing', โรคเบาหวาน: '123 | Target', Self: '789 | Self' });
  expect(output.match(/\/articles\/target/g)).toHaveLength(2);
  expect(output.match(/\/stub\/456/g)).toHaveLength(1);
  expect(output).not.toContain('/stub/789');
  expect(output).toContain('Targets');
  expect(output).toContain('/existing');
  expect(output).not.toContain('thaioml-snomed-links');
});

it('rejects unsafe or malformed authored concept links', () => {
  const tree: Root = { type: 'root', children: [{ type: 'paragraph', children: [{ type: 'link', url: 'snomed:../../secret', children: [] }] }] };
  expect(() => transform(tree)).toThrow('Invalid SNOMED link');
});

it('provides contextual canonical labels for abbreviated links without changing visible text', () => {
  const tree: Root = { type: 'root', children: [
    { type: 'paragraph', children: [{ type: 'text', value: 'MS and ' }, { type: 'link', url: 'snomed:123', children: [{ type: 'text', value: 'T' }] }] },
    { type: 'paragraph', children: [{ type: 'linkReference', identifier: 'short', referenceType: 'full', children: [{ type: 'text', value: 'T' }] }] },
    { type: 'definition', identifier: 'short', url: 'snomed:123' },
  ] };
  transform(tree, {}, { MS: '456 | Multiple sclerosis' });
  const first = tree.children[0];
  if (first.type !== 'paragraph') throw new Error('Expected paragraph');
  expect(first.children[0]).toMatchObject({ type: 'link', url: '/stub/456', children: [{ type: 'text', value: 'MS' }], data: { hProperties: { 'data-terminology-label': 'Multiple sclerosis' } } });
  expect(first.children[2]).toMatchObject({ data: { hProperties: { 'data-terminology-label': 'Target' } } });
  expect(tree.children[1]).toMatchObject({ children: [{ data: { hProperties: { 'data-terminology-label': 'Target' } } }] });
});
