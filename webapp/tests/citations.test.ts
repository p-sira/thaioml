import { citationGroups, citationErrors, numberReferences, validateCitationDocument } from '@/lib/citations';
import { remarkCitations } from '@/lib/remark-citations';
import { stringifyArticleDocument } from '@/lib/article-document';
import { parseTreatmentDetailsOpening, treatmentDetailsMarkdownOpening } from '@/lib/treatment-details';
import type { Root } from 'mdast';

const references = [{ id: 'a', text: 'First source.' }, { id: 'b', text: 'Second source.' }, { id: 'unused', text: 'Additional reading.' }];

function withReferences(tree: Root, body: string, records = references) {
  const value = JSON.stringify(records);
  const block = '```thaioml-references\n' + value + '\n```';
  const offset = body.length + 2;
  tree.children.push({ type: 'code', lang: 'thaioml-references', value, position: {
    start: { line: 3, column: 1, offset },
    end: { line: 5, column: 4, offset: offset + block.length },
  } });
  return body + '\n\n' + block;
}

describe('Article citations', () => {
  it('recognizes groups and nested formatting, excluding escaped syntax, code, links and attributes', () => {
    const markdown = '- **Evidence [@b; @a; @b]** and [@b].\n\n\\[@literal] `[@code]` [label [@link]](https://example.org/[@url]) <span title="[@attribute]">text</span>\n\n![Image [@alt]](image.png) [@linked]\n\n[@linked]: https://example.org\n\n```\n[@fenced]\n```';
    expect(citationGroups(markdown)).toEqual([['b', 'a'], ['b']]);
    expect([...numberReferences(references, citationGroups(markdown))]).toEqual([['b', 1], ['a', 2], ['unused', 3]]);
  });

  it('rejects invalid reference records, duplicates, unsafe URLs and missing keys', () => {
    expect(citationErrors([{ id: 'a', text: '' }, { id: 'a', text: 'Other', url: 'javascript:alert(1)' }, { id: 'bad id', text: 'Invalid ID' }], [['missing']])).toEqual(expect.arrayContaining([
      'Reference 1 needs reference text.', 'Duplicate reference ID: a.', 'Reference 2 URL must be an absolute HTTP(S) URL.', 'Missing reference: missing.',
    ]));
    expect(() => validateCitationDocument(stringifyArticleDocument('[@missing]', { references: 'invalid' }))).toThrow('references must be an array');
    expect(() => validateCitationDocument('---\nreferences: []\n---\nBody')).toThrow('not in frontmatter');
    expect(() => validateCitationDocument('Uncited legacy document.')).not.toThrow();
  });

  it('round-trips treatment details and counts their references in teaching order', () => {
    const value = { details: 'Dose: 5 mg\nCompare < 10 & "adjust" | path\\name.', referenceIds: ['b', 'a'] };
    const open = treatmentDetailsMarkdownOpening({ ...value, referenceIds: ['b', 'a', 'b'] });
    expect(open).toContain('&#10;');
    expect(open).toContain('&#124;');
    expect(parseTreatmentDetailsOpening(open)).toEqual(value);
    const mark = open + '**Drug** and [drug](snomed:123)</span>';
    expect(citationGroups(`${mark} [@a].\n\n\`${mark}\`\n\n\`\`\`md\n${mark}\n\`\`\``)).toEqual([['b', 'a'], ['a']]);
    expect(() => validateCitationDocument(stringifyArticleDocument(mark, { references }))).not.toThrow();
    expect(() => validateCitationDocument(stringifyArticleDocument(mark, { references: [references[0]] }))).toThrow('Missing reference: b');
  });

  it('rejects malformed and nested treatment annotations without interpreting their contents as HTML', () => {
    const open = treatmentDetailsMarkdownOpening({ details: 'Details', referenceIds: ['a'] });
    const malformed = [
      open + 'Drug',
      open + open + 'Drug</span></span>',
      open + '</span>',
      '**' + open + 'Drug** more</span>',
      open + 'Drug [@a]</span>',
      '<span data-treatment-details="Details" data-treatment-refs="">Drug</span>',
      '<span data-treatment-details="Details" data-treatment-refs="a" onclick="alert(1)">Drug</span>',
    ];
    for (const mark of malformed) {
      expect(() => validateCitationDocument(stringifyArticleDocument(mark, { references }))).toThrow(/treatment details/i);
    }
    expect(() => treatmentDetailsMarkdownOpening({ details: 'Dose', referenceIds: [] })).toThrow('at least one reference');
    expect(() => treatmentDetailsMarkdownOpening({ details: 'x'.repeat(4001), referenceIds: ['a'] })).toThrow('1–4000');
  });

  it('preserves literal escaped citations and generates numbered links and backlinks with safe text nodes', () => {
    const body = '\\[@literal] then [@b; @a] and [@b]. Compare [@a; @b].';
    const tree: Root = { type: 'root', children: [{ type: 'paragraph', children: [{ type: 'text', value: body.slice(1), position: { start: { line: 1, column: 1, offset: 0 }, end: { line: 1, column: body.length + 1, offset: body.length } } }] }] };
    const source = withReferences(tree, body, [{ id: 'a', text: '<script>alert(1)</script>' }, { id: 'b', text: 'Second' }, { id: 'unused', text: 'Uncited' }]);
    const transform = remarkCitations.call({} as never) as (tree: Root, file: unknown) => void;
    transform(tree, { value: source, data: {}, fail: (message: string) => { throw new Error(message); } });
    const output = JSON.stringify(tree);
    expect(output).toContain('[@literal] then ');
    expect(output).toContain('#reference-b');
    expect(output).toContain('"data-reference-preview":"Second"');
    expect(output).toContain('"data-reference-label":"Reference 1"');
    expect(output).toContain('#citation-3');
    expect(tree.children[0]).toMatchObject({ children: expect.arrayContaining([
      { type: 'mdxJsxTextElement', name: 'sup', attributes: [], data: { citationGenerated: true }, children: [
        { type: 'text', value: '[' },
        expect.objectContaining({ url: '#reference-b', children: [{ type: 'text', value: '1' }], data: { hProperties: expect.objectContaining({ id: 'citation-5' }) } }),
        { type: 'text', value: ', ' },
        expect.objectContaining({ url: '#reference-a', children: [{ type: 'text', value: '2' }], data: { hProperties: expect.objectContaining({ id: 'citation-4' }) } }),
        { type: 'text', value: ']' },
      ] },
    ]) });
    expect(output).toContain('"url":"#citation-5"');
    expect(output).toContain('"url":"#citation-4"');
    expect(output).toContain('"value":"<script>alert(1)</script>"');
    expect(output.indexOf('"id":"reference-b"')).toBeLessThan(output.indexOf('"id":"reference-a"'));
    expect(output.indexOf('"id":"reference-a"')).toBeLessThan(output.indexOf('"id":"reference-unused"'));
    expect(tree.children.some(node => node.type === 'code')).toBe(false);
  });

  it('reads the terminal reference container when Fumadocs has removed YAML', () => {
    const body = 'Evidence [@a].';
    const tree: Root = { type: 'root', children: [{ type: 'paragraph', children: [{ type: 'text', value: body, position: { start: { line: 1, column: 1, offset: 0 }, end: { line: 1, column: body.length + 1, offset: body.length } } }] }] };
    const transform = remarkCitations.call({} as never) as (tree: Root, file: unknown) => void;
    transform(tree, { value: withReferences(tree, body), data: { frontmatter: { title: 'Evidence' } }, fail: (message: string) => { throw new Error(message); } });
    expect(JSON.stringify(tree)).toContain('#reference-a');
    expect(JSON.stringify(tree)).toContain('reference-unused');
  });
});
