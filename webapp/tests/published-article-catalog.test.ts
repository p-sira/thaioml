/** @jest-environment node */

import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { buildPublishedArticleCatalog } from '@/lib/published-article-catalog';

test('catalog includes only revisable published articles and omits editorial assignments and bodies', () => {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'thaioml-published-'));
  try {
    fs.writeFileSync(path.join(directory, 'asthma.md'), [
      '---', 'title: Asthma', 'review_status: published', 'snomed_id: "195967001"',
      'assigned_editor: user_editor', 'active_author: user_author', 'authors: [user_contributor]',
      'specialty: [Pulmonology]', 'editorial_division: [Medicine]', 'synonyms: [" Bronchial asthma ", "BA", "BA", 123, " "]', '---', '# Asthma', '', 'Article **body** [has words](https://example.com/path/ignore/link).',
      '', '![Ignore alternate description](https://example.com/image/ignore/these/words.png)',
      '', 'https://example.com/another/bare/url [@ignore_marker]',
      '', '| Words | count |', '| --- | --- |', '| in | tables |',
      '', '```thaioml-references', '[{"id": "ignore_marker", "text": "Ignore reference entry"}]', '```',
    ].join('\n'));
    fs.writeFileSync(path.join(directory, 'draft.md'), '---\ntitle: Draft\nreview_status: drafting\n---\n');
    fs.writeFileSync(path.join(directory, 'index.mdx'), '---\ntitle: Index\nreview_status: published\n---\n');
    fs.writeFileSync(path.join(directory, 'broad.md'), '---\ntitle: Broad\nreview_status: published\nauthor_contribution:\n  weight: 2\n  rationale: Covers several subtopics.\n---\nTeaching text.\n');
    fs.writeFileSync(path.join(directory, 'invalid.md'), '---\ntitle: Invalid\nreview_status: published\nauthor_contribution:\n  weight: 3\n---\nTeaching text.\n');
    expect(buildPublishedArticleCatalog(directory)).toEqual([{
      path: 'articles/asthma.md',
      data: { title: 'Asthma', review_status: 'published', snomed_id: '195967001', authors: ['user_contributor'], editorial_division: ['Medicine'], synonyms: ['Bronchial asthma', 'BA'], bodyWordCount: 8 },
    }, {
      path: 'articles/broad.md',
      data: { title: 'Broad', review_status: 'published', bodyWordCount: 2, authorContributionWeight: 2 },
    }, {
      path: 'articles/invalid.md',
      data: { title: 'Invalid', review_status: 'published', bodyWordCount: 2, authorContributionWeight: 0 },
    }]);
  } finally {
    fs.rmSync(directory, { recursive: true, force: true });
  }
});
