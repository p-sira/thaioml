import { editorialActor } from '@/lib/editorial-access';
import {
  canRevokeCertificate, certificateTiers, contributionTotal, eligibleRanks, qualifyingArticles, recipientEligible,
  type CertificateRequest, type SignerRank,
} from '@/lib/certificate-policy';

const recipient = 'user_recipient';
const division = 'Medicine';
const section = 'Medicine / Cardiology';
const article = { path: 'articles/article.md', title: 'Article', divisions: [division] };
const ranks = ['chief_executive', 'editor_in_chief', 'division_editor', 'section_editor'] as const;
const actor = (roles: string[], divisions = [division], sections = [section], id = 'user_signer') =>
  editorialActor(id, { roles, editorialDivisions: divisions, editorialSections: sections });

test.each<{ award: CertificateRequest; first: SignerRank[]; pairs: string[] }>([
  { award: { type: 'editor_in_chief' }, first: ['chief_executive'], pairs: [] },
  { award: { type: 'division_editor', scope: division }, first: ['editor_in_chief'], pairs: [] },
  { award: { type: 'section_editor', scope: section }, first: ['division_editor'], pairs: ['division_editor:editor_in_chief'] },
  { award: { type: 'author_overall', tier: 'bronze' }, first: ['editor_in_chief', 'division_editor'],
    pairs: ['editor_in_chief:division_editor', 'division_editor:editor_in_chief'] },
  { award: { type: 'author_section', scope: section, tier: 'bronze' }, first: ['editor_in_chief', 'division_editor', 'section_editor'],
    pairs: ['editor_in_chief:division_editor', 'editor_in_chief:section_editor', 'division_editor:editor_in_chief',
      'division_editor:section_editor', 'section_editor:editor_in_chief', 'section_editor:division_editor'] },
])('enforces signer order and distinct ranks for $award.type', ({ award, first, pairs }) => {
  for (const role of ranks) {
    expect(eligibleRanks(actor([role]), recipient, award, [article])).toEqual(first.includes(role) ? [role] : []);
    expect(eligibleRanks(actor([role], [division], [section], recipient), recipient, award, [article])).toEqual([]);
    for (const other of ranks) {
      if (!first.includes(other) || award.type === 'editor_in_chief' || award.type === 'division_editor') continue;
      expect(eligibleRanks(actor([role]), recipient, award, [article], { userId: 'user_first', rank: other }))
        .toEqual(pairs.includes(`${other}:${role}`) ? [role] : []);
      expect(eligibleRanks(actor([role]), recipient, award, [article], { userId: 'user_signer', rank: other })).toEqual([]);
    }
  }
  expect(eligibleRanks(actor(['admin', 'editor', 'author']), recipient, award, [article])).toEqual([]);
  expect(canRevokeCertificate(['chief_executive'], award)).toBe(true);
  expect(canRevokeCertificate(['editor_in_chief'], award)).toBe(award.type !== 'editor_in_chief');
  expect(canRevokeCertificate(['division_editor', 'admin'], award)).toBe(false);
});

test('requires the parent division and full section scope, including for recipients', () => {
  const appointment = { type: 'section_editor', scope: section } as const;
  const sectionAward = { type: 'author_section', scope: section, tier: 'bronze' } as const;
  expect(eligibleRanks(actor(['division_editor'], ['Pediatrics']), recipient, appointment, [])).toEqual([]);
  expect(eligibleRanks(actor(['division_editor'], ['Pediatrics']), recipient, sectionAward, [article])).toEqual([]);
  expect(eligibleRanks(actor(['section_editor'], [], ['Pediatrics / Cardiology']), recipient, sectionAward, [article])).toEqual([]);
  expect(eligibleRanks(actor(['division_editor'], ['Pediatrics']), recipient, { type: 'author_overall', tier: 'bronze' }, [article])).toEqual([]);
  expect(recipientEligible(actor(['section_editor'], [], ['Pediatrics / Cardiology']), appointment, [])).toBe(false);
  expect(recipientEligible(actor(['section_editor']), appointment, [])).toBe(true);
  expect(recipientEligible(actor(['division_editor'], ['Pediatrics']), { type: 'division_editor', scope: division }, [])).toBe(false);
  expect(recipientEligible(actor(['division_editor']), { type: 'division_editor', scope: division }, [])).toBe(true);
  expect(recipientEligible(actor(['admin']), { type: 'editor_in_chief' }, [])).toBe(false);
});

test.each(Object.keys(certificateTiers) as (keyof typeof certificateTiers)[])('counts distinct credited publications at the %s threshold', tier => {
  const minimum = certificateTiers[tier].minimum;
  const articles = Array.from({ length: minimum }, (_, i) => ({ path: `articles/article-${i}.md`,
    data: { title: `Article ${i}`, authors: [recipient, recipient], review_status: 'published', bodyWordCount: 150,
      editorial_section: [section, section.toLowerCase(), 'Pediatrics / Cardiology'] } }));
  const duplicates = [articles[0], { ...articles[0], data: { ...articles[0].data, title: 'Revised article' } }];
  const excluded = [{ path: 'articles/draft.md', data: { ...articles[0].data, review_status: 'drafting' } },
    { path: 'articles/reviewer.md', data: { ...articles[0].data, authors: [], reviewers: [recipient] } },
    { path: 'articles/other-section.md', data: { ...articles[0].data, authors: ['user_other'], editorial_section: ['Cardiology'] } }];
  const awards = [{ type: 'author_overall', tier }, { type: 'author_section', scope: section, tier },
    { type: 'author_section', scope: 'Pediatrics / Cardiology', tier }] as const;
  for (const award of awards) {
    const below = qualifyingArticles([...articles.slice(0, -1), ...duplicates, ...excluded], recipient, award);
    expect(below).toHaveLength(minimum - 1);
    expect(recipientEligible(actor([], [], [], recipient), award, below)).toBe(false);
    const at = qualifyingArticles([...articles, ...duplicates, ...excluded], recipient, award);
    expect(at).toHaveLength(minimum);
    expect(recipientEligible(actor([], [], [], recipient), award, at)).toBe(true);
  }
  expect(qualifyingArticles([{ path: 'articles/tag-only.md', data: { ...articles[0].data, editorial_section: [], tags: [section] } }],
    recipient, awards[1])).toEqual([]);
});


test('applies the published body word thresholds and caps credit at one per article', () => {
  const lengths = [0, 99, 100, 149, 150, 299, 300, 975];
  const articles = lengths.map(bodyWordCount => ({
    path: `articles/words-${String(bodyWordCount).padStart(3, '0')}.md`,
    data: { authors: [recipient], bodyWordCount, review_status: 'published' },
  }));
  const evidence = qualifyingArticles(articles, recipient, { type: 'author_overall', tier: 'bronze' });
  expect(evidence.map(({ path, credit }) => [path, credit])).toEqual([
    ['articles/words-100.md', 0.5], ['articles/words-149.md', 0.5],
    ['articles/words-150.md', 1], ['articles/words-299.md', 1],
    ['articles/words-300.md', 1], ['articles/words-975.md', 1],
  ]);
});

test.each(Object.keys(certificateTiers) as (keyof typeof certificateTiers)[])('sums mixed credits toward %s without rounding up', tier => {
  const minimum = certificateTiers[tier].minimum;
  const lengths = [...Array<number>(minimum - 2).fill(150), 300, 100, 149];
  const articles = lengths.map((bodyWordCount, index) => ({
    path: `articles/credit-${index}.md`, data: { authors: [recipient], bodyWordCount,
      review_status: 'published', editorial_section: [section] },
  }));
  for (const award of [{ type: 'author_overall', tier }, { type: 'author_section', tier, scope: section }] as const) {
    const below = qualifyingArticles(articles.slice(0, -1), recipient, award);
    expect(contributionTotal(below)).toBe(minimum - 0.5);
    expect(recipientEligible(actor([], [], [], recipient), award, below)).toBe(false);
    const at = qualifyingArticles([...articles, articles[0]], recipient, award);
    expect(contributionTotal(at)).toBe(minimum);
    expect(recipientEligible(actor([], [], [], recipient), award, at)).toBe(true);
  }
});
