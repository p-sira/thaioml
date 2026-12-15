import { useState } from 'react';
import { z } from 'zod';
import { Button } from '@/components/ui/Button';
import { Modal } from '@/components/ui/Modal';
import { parseArticleDocument, type ArticleDocument } from '@/lib/article-document';
import { referenceErrors } from '@/lib/citations';
import { validateArticleSynonyms } from '@/lib/article-synonyms';
import { normalizeArticleSnomedId, terminologyLinks } from '@/lib/terminology';
import { ARTICLE_STATUSES } from '@/lib/editorial';

const commentAuthor = z.object({ id: z.string(), name: z.string(), username: z.string(), avatar: z.string().nullish(), role: z.string().nullish() });
const commentReply = z.object({ id: z.string(), createdAt: z.string(), author: commentAuthor, content: z.string() });
const importedMetadata = z.object({
  title: z.string(),
  review_status: z.string().refine(status => ARTICLE_STATUSES.some(([value]) => value === status), 'Invalid review status.'),
  abstract: z.string().nullish(),
  snomed_id: z.union([z.string(), z.number()]).nullish(),
  active_author: z.string().nullish(),
  assigned_editor: z.string().nullish(),
  comments: z.array(commentReply.extend({
    status: z.enum(['open', 'resolved']), highlightedText: z.string().nullish(),
    resolvedBy: commentAuthor.nullish(), replies: z.array(commentReply).optional(),
  })).nullish(),
});

export default function ImportMarkdownDialog({ onImport, onClose }: {
  onImport: (document: ArticleDocument) => void;
  onClose: () => void;
}) {
  const [source, setSource] = useState('');
  const [error, setError] = useState('');

  function submit() {
    try {
      if (!/^\uFEFF?---[ \t]*\r?\n(?:[^\n]*\n)*?---[ \t]*(?:\r?\n|$)/.test(source)) {
        throw new Error('Paste the complete article Markdown, including its opening and closing YAML metadata delimiters.');
      }
      const document = parseArticleDocument(source);
      const result = importedMetadata.safeParse(document.data);
      if (!result.success) throw new Error(result.error.issues.map(issue => `${issue.path.join('.')}: ${issue.message}`).join('\n'));
      normalizeArticleSnomedId(document.data);
      if (typeof document.data.snomed_id === 'number') throw new Error('Enter the SNOMED CT concept ID as a quoted string of digits.');
      const errors = referenceErrors(document.data.references);
      if (errors.length) throw new Error(errors.join('\n'));
      if (!validateArticleSynonyms(document.data.synonyms)) throw new Error('Synonyms must be a list of nonempty strings.');
      terminologyLinks(document.data.snomed_links);
      // YAML aliases must not produce circular data in the editor or its backup.
      JSON.stringify(document.data);
      onImport(document);
      onClose();
    } catch (error) {
      setError(error instanceof Error ? error.message : 'Unable to import this article.');
    }
  }

  return <Modal title="Import Markdown" description="Paste a complete article, including its metadata, references and medical term links." onClose={onClose} wide closeOnOutside={false}>
    <form className="space-y-3 p-5" onSubmit={event => { event.preventDefault(); submit(); }}>
      <p>This replaces the open article with unsaved edits. Review the body and metadata before saving. Existing review records and media inventory are retained; imported published articles open as drafts.</p>
      <label className="block font-medium">Complete article Markdown
        <textarea data-dialog-focus required rows={14} className="mt-1 w-full rounded-md border border-border bg-background p-3 font-mono text-xs font-normal"
          value={source} onChange={event => { setSource(event.target.value); setError(''); }} />
      </label>
      {error && <p role="alert" className="whitespace-pre-line text-red-600">{error}</p>}
      <div className="flex justify-end gap-2">
        <Button variant="ghost" onClick={onClose}>Cancel</Button>
        <Button type="submit" disabled={!source.trim()}>Import into editor</Button>
      </div>
    </form>
  </Modal>;
}
