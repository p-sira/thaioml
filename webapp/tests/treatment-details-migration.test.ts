import './citation-editor-fixtures';
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { Editor } from '@tiptap/core';
import type { MarkdownStorage } from 'tiptap-markdown';
import { articleEditorExtensions } from '@/components/cms/Editor';
import { validateCitationDocument, treatmentReferenceGroups } from '@/lib/citations';
import { stripArticleTitle } from '@/lib/article-title';
import { validateTreatmentDetailsSource, validateTreatmentDetailsRoundTrip, treatmentDetailsSnapshot } from '@/components/cms/extensions/TreatmentDetails';

// Opt-in check against the separate editorial worktree:
// THAIOML_EDITORIAL_DIR=/path/to/thaioml-editorial npm test -- --runInBand tests/treatment-details-migration.test.ts
const directory = process.env.THAIOML_EDITORIAL_DIR;
(directory ? it : it.skip)('round-trips every actual migrated marked body through the Studio extension set', () => {
  const failures: string[] = [];
  let files = 0, marks = 0;
  for (const folder of ['editorial', 'articles']) {
    for (const filename of readdirSync(join(directory!, folder)).filter(name => name.endsWith('.md')).sort()) {
      const path = join(directory!, folder, filename);
      const source = readFileSync(path, 'utf8');
      if (!/data-treatment-/i.test(source)) continue;
      let editor: Editor | undefined;
      try {
        const document = validateCitationDocument(source);
        const body = stripArticleTitle(document.content, document.data.title);
        const groups = treatmentReferenceGroups(body);
        if (!groups.length) continue;
        files++;
        marks += groups.length;
        editor = new Editor({ extensions: articleEditorExtensions(), content: body });
        validateTreatmentDetailsSource(editor, body, document.data.references, editor.state.doc);
        const markdown = (editor.storage as unknown as { markdown: MarkdownStorage }).markdown.getMarkdown();
        validateTreatmentDetailsRoundTrip(editor, markdown);
        const snapshot = treatmentDetailsSnapshot(editor.state.doc);
        editor.commands.setContent(markdown);
        if (JSON.stringify(treatmentDetailsSnapshot(editor.state.doc)) !== JSON.stringify(snapshot)) throw new Error('Annotation changed when serialized Markdown was reopened.');
      } catch (error) { failures.push(`${folder}/${filename}: ${error instanceof Error ? error.message : error}`); }
      finally { editor?.destroy(); }
    }
  }
  console.info(`Checked ${files} marked articles and ${marks} treatment annotations.`);
  expect(files).toBeGreaterThan(0);
  expect(failures).toEqual([]);
}, 120_000);
