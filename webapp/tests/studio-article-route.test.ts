import { studioArticleFilePath, studioArticleHref } from '@/lib/studio-article-route';

it('maps canonical Studio URLs to unchanged Git paths', () => {
  const path = 'editorial/gram-stain-62777006.md';
  expect(studioArticleHref(path)).toBe('/studio/editorial/gram-stain-62777006');
  expect(studioArticleFilePath(['editorial', 'gram-stain-62777006'])).toBe(path);
});

it.each([
  ['articles', 'topic'],
  ['editorial'],
  ['editorial', 'nested', 'topic'],
  ['editorial', '../topic'],
  ['editorial', 'nested/topic'],
  ['editorial', 'topic.md'],
  ['editorial', 'topic.txt'],
  ['editorial', ''],
  ['editorial/topic'],
])('rejects invalid or noncanonical draft route segments (%s)', (...segments) => {
  expect(studioArticleFilePath(segments)).toBeNull();
});
