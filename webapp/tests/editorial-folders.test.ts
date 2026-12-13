import { applyEditorialCollections, editorialCollectionMembership } from '@/lib/editorial-collections';
import { buildEditorialFolders, editorialFolderValues, findEditorialFolder } from '@/lib/editorial-folders';
import type { ArticleData, EditorialArticle } from '@/lib/editorial';

const article = (slug: string, data: ArticleData = {}): EditorialArticle => ({ path: `webapp/content/docs/editorial/${slug}.md`, data });

describe('Editorial virtual folders', () => {
  it('supports overlapping, normalized routes, distinct members and uncategorized articles', () => {
    const bacterium = article('microbe', {
      type: 'organism',
      editorial_division: ['Medical Microbiology', 'Teaching', 'Pediatrics'],
      editorial_section: ['Bacteria', 'Teaching / Revision'],
      tags: ['bacteriology'],
    });
    const drug = article('drug', { type: 'drug', editorial_division: ['Medical Science'], editorial_section: ['Medical Science / Pharmacology'], tags: ['antibacterial pharmacology'] });
    const deprecatedMetadata = { title: 'Legacy article', specialty: ['Ophthalmology'] };
    const other = article('other', deprecatedMetadata);
    const root = buildEditorialFolders([bacterium, drug, other]);
    expect(root.articles.size).toBe(3);
    expect(findEditorialFolder(root, 'all/infectious%20diseases')?.articles.size).toBe(2);
    expect(findEditorialFolder(root, 'all/microbiology/bacteria')?.articles).toEqual(new Set([bacterium.path]));
    expect(findEditorialFolder(root, 'all/infectious%20diseases/microbiology/bacteria')?.articles).toEqual(new Set([bacterium.path]));
    expect(findEditorialFolder(root, 'all/teaching/revision')?.articles).toEqual(new Set([bacterium.path]));
    expect(findEditorialFolder(root, 'all/pediatrics')?.articles).toEqual(new Set([bacterium.path]));
    expect(findEditorialFolder(root, 'all/infectious%20diseases/antimicrobials')?.articles).toEqual(new Set([drug.path]));
    expect(findEditorialFolder(root, 'uncategorized')?.articles).toEqual(new Set([other.path]));
    expect(findEditorialFolder(root, 'all/ophthalmology')).toBeUndefined();
    expect(editorialFolderValues([' Medical Microbiology ', 'Microbiology', 'constructor', null])).toEqual(['Microbiology', 'constructor']);
  });

  it('keeps identically named sections under their own divisions', () => {
    const adult = article('adult', { editorial_division: ['Medicine'], editorial_section: ['Medicine / Cardiology'] });
    const pediatric = article('child', { editorial_division: ['Pediatrics'], editorial_section: ['Pediatrics / Cardiology'] });
    const root = buildEditorialFolders([adult, pediatric]);
    expect(findEditorialFolder(root, 'all/medicine/cardiology')?.articles).toEqual(new Set([adult.path]));
    expect(findEditorialFolder(root, 'all/pediatrics/cardiology')?.articles).toEqual(new Set([pediatric.path]));
  });

  it('uses only actual classification links to matching concepts and types in visible hubs', () => {
    const hub = article('bacteria', { snomed_id: '409822003', type: 'organism' });
    const microbe = article('microbe', { id: '123', type: 'organism' });
    const incidental = article('incidental', { snomed_id: '124', type: 'organism' });
    const illness = article('illness', { snomed_id: '125', type: 'disorder' });
    const hidden = article('hidden', { snomed_id: '126', type: 'organism' });
    const code = article('code', { snomed_id: '127', type: 'organism' });
    const body = '# Bacteria\n\n## [Gram-positive bacteria](snomed:8745002)\n\n- [Microbe](snomed:123) causes [illness](snomed:125).\n- [Hidden](snomed:126)\n\n`[Code](snomed:127)`\n\n## Clinical application\n\n- [Incidental](snomed:124)';
    const membership = editorialCollectionMembership(hub, body)!;
    const scoped = [hub, microbe, incidental, illness, code];
    const root = buildEditorialFolders(applyEditorialCollections(scoped, [membership]));
    expect(findEditorialFolder(root, 'all/microbiology/bacteria')?.articles).toEqual(new Set([hub.path, microbe.path]));
    expect(root.articles.has(hidden.path)).toBe(false);
    const onlyMicrobe = buildEditorialFolders(applyEditorialCollections([microbe], [membership]));
    expect(findEditorialFolder(onlyMicrobe, 'all/microbiology/bacteria')).toBeUndefined();
  });

  it('does not misclassify clinical articles using organism or antimicrobial tags', () => {
    const disease = article('disease', { type: 'disorder', editorial_division: ['Medicine'], editorial_section: ['Medicine / Infectious Diseases'], tags: ['bacteriology', 'antibacterial pharmacology', 'respiratory infection'] });
    const root = buildEditorialFolders([disease]);
    expect(findEditorialFolder(root, 'all/microbiology/bacteria')).toBeUndefined();
    expect(findEditorialFolder(root, 'all/infectious%20diseases/antimicrobials')).toBeUndefined();
    expect(findEditorialFolder(root, 'all/infectious%20diseases/infections%20by%20system/respiratory')?.articles.size).toBe(1);
  });
});
