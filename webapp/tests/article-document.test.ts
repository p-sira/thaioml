import { parseArticleDocument, parseHistoricalArticleDocument, stringifyArticleDocument } from '@/lib/article-document';
import { articleRevisionFingerprint } from '@/lib/editorial-review';
import { draftSummary } from '@/lib/editorial-summary';
import matter from 'gray-matter';

const body = '# Topic\n\nClaim [@a].\n\n```js\nconsole.log("ordinary code");\n```\n';
const data = { title: 'Topic', review_status: 'drafting', references: [{ id: 'a', text: 'Source' }], snomed_links: { Claim: '123 | Claim' } };

it('stores containers outside YAML and preserves the substantive content fingerprint', () => {
  const legacy = matter.stringify(body, data);
  expect(() => parseArticleDocument(legacy)).toThrow('not in frontmatter');
  const previous = parseHistoricalArticleDocument(legacy);
  const next = stringifyArticleDocument(previous.content, previous.data);
  expect(matter(next).data).toEqual({ title: 'Topic', review_status: 'drafting' });
  const parsed = parseArticleDocument(next);
  expect(parsed).toEqual({ data, content: body });
  expect(articleRevisionFingerprint(parsed.content, parsed.data)).toBe(articleRevisionFingerprint(previous.content, previous.data));
  expect(stringifyArticleDocument(parsed.content, parsed.data)).toBe(next);
  expect(draftSummary('editorial/topic.md', next).article.data).toEqual({ title: 'Topic', review_status: 'drafting' });
});

it('rejects duplicate, unclosed, invalid or nonterminal containers', () => {
  const block = '```thaioml-references\n[]\n```';
  expect(() => parseArticleDocument(block + '\n\n' + block)).toThrow('Duplicate article field');
  expect(() => parseArticleDocument(block + '\n\nTeaching content')).toThrow('at the end');
  expect(() => parseArticleDocument('```thaioml-references\n[]')).toThrow('Unclosed');
  expect(() => parseArticleDocument('```thaioml-references\ninvalid\n```')).toThrow('Invalid JSON');
  expect(() => stringifyArticleDocument(block, {})).toThrow('cannot be added');
});

it('does not extract reserved-looking examples inside ordinary code fences', () => {
  const example = '````markdown\n```thaioml-references\n[]\n```\n````\n';
  expect(parseArticleDocument(example).content).toBe(example);
});

it.each(['---js', '---javascript', '\uFEFF---javascript', '---json'])('rejects language-selected frontmatter: %s', delimiter => {
  const raw = delimiter + '\n({ title: "Untrusted" })\n---\nBody';
  expect(() => parseArticleDocument(raw)).toThrow('plain YAML');
  expect(() => parseHistoricalArticleDocument(raw)).toThrow('plain YAML');
  expect(() => draftSummary('editorial/topic.md', raw)).toThrow('plain YAML');
});

it('serializes teaching text without parsing it as frontmatter', () => {
  const text = '---javascript\nExample\n---\n';
  expect(parseArticleDocument(stringifyArticleDocument(text, { title: 'Example' })).content).toBe(text);
});

it.each([{}, data])('normalizes terminal newlines without changing review fingerprints (%j)', metadata => {
  const article = { title: 'Topic', ...metadata };
  const canonical = stringifyArticleDocument('Claim.\n', article);
  expect(canonical.endsWith('\n')).toBe(true);
  expect(canonical.endsWith('\n\n')).toBe(false);
  const expected = parseArticleDocument(canonical);
  for (const ending of ['', '\n', '\n\n', '\r\n\r\n']) {
    expect(stringifyArticleDocument('Claim.' + ending, article)).toBe(canonical);
    const previous = parseArticleDocument(canonical.slice(0, -1) + ending);
    expect(articleRevisionFingerprint(previous.content, previous.data))
      .toBe(articleRevisionFingerprint(expected.content, expected.data));
  }
});

it('does not add a terminal blank line to empty articles', () => {
  const stored = stringifyArticleDocument('', { title: 'Pitch' });
  expect(stored.endsWith('---\n')).toBe(true);
  expect(parseArticleDocument(stored).content).toBe('');
});
