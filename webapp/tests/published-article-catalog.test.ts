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
      'specialty: [Pulmonology]', 'editorial_division: [Medicine]', 'synonyms: [" Bronchial asthma ", "BA", "BA", 123, " "]', '---', 'Article body',
    ].join('\n'));
    fs.writeFileSync(path.join(directory, 'draft.md'), '---\ntitle: Draft\nreview_status: drafting\n---\n');
    fs.writeFileSync(path.join(directory, 'index.mdx'), '---\ntitle: Index\nreview_status: published\n---\n');
    expect(buildPublishedArticleCatalog(directory)).toEqual([{
      path: 'articles/asthma.md',
      data: { title: 'Asthma', review_status: 'published', snomed_id: '195967001', authors: ['user_contributor'], editorial_division: ['Medicine'], synonyms: ['Bronchial asthma', 'BA'] },
    }]);
  } finally {
    fs.rmSync(directory, { recursive: true, force: true });
  }
});
