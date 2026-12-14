import { emptyImageAttribution, formatImageAttribution, parseImageAttribution, legacyImageLicense, otherImageLicense } from '@/lib/image-attribution';

const attribution = { caption: 'Clinical finding', creator: 'Author; coauthor', source: 'https://example.org/figure', license: 'CC BY-NC-ND 4.0', notes: 'Original figure; metadata removed.' };

it('round-trips independently editable fields in the Markdown title', () => {
  const title = formatImageAttribution(attribution);
  expect(parseImageAttribution(title)).toEqual(attribution);
  expect(parseImageAttribution(formatImageAttribution({ ...attribution, notes: '' }))).toEqual({ ...attribution, notes: '' });
  expect(parseImageAttribution(formatImageAttribution({ ...attribution, license: `${otherImageLicense}: Written permission from the creator for web publication` }))?.license).toContain('Written permission');
});

it('rejects missing or ambiguous license and attribution fields', () => {
  for (const field of ['caption', 'creator', 'source', 'license'] as const) {
    expect(() => formatImageAttribution({ ...attribution, [field]: ' ' })).toThrow();
  }
  expect(() => formatImageAttribution(emptyImageAttribution)).toThrow();
  expect(() => formatImageAttribution({ ...attribution, license: 'Unknown' })).toThrow();
  expect(() => formatImageAttribution({ ...attribution, license: otherImageLicense })).toThrow();
  expect(() => formatImageAttribution({ ...attribution, notes: '; License: CC0 1.0' })).toThrow();
  expect(legacyImageLicense('Figure. Author; Source: https://example.org; CC BY-NC 4.0 (https://creativecommons.org/licenses/by-nc/4.0/).')).toBe('CC BY-NC 4.0');
  expect(legacyImageLicense('Caption only')).toBe('');
  expect(legacyImageLicense('Caption; License: unknown')).toBe('');
});
