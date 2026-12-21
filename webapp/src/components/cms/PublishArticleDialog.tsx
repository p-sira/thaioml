"use client";

import { Loader2 } from 'lucide-react';
import { SelectField } from '@/components/ui/SelectField';
import { useMemo, useState } from 'react';
import { Button } from '@/components/ui/Button';
import { Modal } from '@/components/ui/Modal';
import { articleBodyWordCount } from '@/lib/article-word-count';
import type { ArticleDocument } from '@/lib/article-document';
import { authorContributionAssessment, authorContributionLevels, wordCountContribution, type AuthorContributionAssessment } from '@/lib/author-contribution';

export function PublishArticleDialog({ article, publishing, onClose, onConfirm }: {
  article: ArticleDocument;
  publishing: boolean;
  onClose: () => void;
  onConfirm: (assessment: AuthorContributionAssessment) => void;
}) {
  const previous = authorContributionAssessment.safeParse(article.data.author_contribution).data;
  const words = useMemo(() => articleBodyWordCount(article.content, article.data.title), [article.content, article.data.title]);
  const defaultWeight = wordCountContribution(words);
  const [weight, setWeight] = useState(String(previous?.weight ?? defaultWeight));
  const [rationale, setRationale] = useState(previous?.rationale ?? '');
  const needsRationale = Number(weight) >= 2;
  const assessment = authorContributionAssessment.safeParse({
    weight: Number(weight),
    ...(needsRationale ? { rationale } : {}),
  });

  return (
    <Modal title="Publish article" description="Choose the article’s authorship weight based on the scope and coverage of this revision." onClose={onClose} dismissible={!publishing}>
      <form className="space-y-4 p-5" onSubmit={event => {
        event.preventDefault();
        if (!publishing && assessment.success) onConfirm(assessment.data);
      }}>
        <p id="publication-word-count" className="text-foreground-muted">
          The saved revision has {words} readable body words. The default weight is {defaultWeight}.
        </p>
        <div className="space-y-1">
          <label htmlFor="publication-weight" className="block font-medium">Significant contributions</label>
          <SelectField id="publication-weight" data-dialog-focus disabled={publishing} required value={weight} onValueChange={setWeight}
            aria-describedby="publication-word-count"
            options={authorContributionLevels.map(({ weight, scope }) => [String(weight), `${weight} · ${scope}`])} />
        </div>
        {needsRationale && (
          <label className="block space-y-1">
            <span className="font-medium">Rationale</span>
            <textarea disabled={publishing} required maxLength={500} rows={3} value={rationale} onChange={event => setRationale(event.target.value)}
              placeholder="Describe the substantial areas this article covers."
              className="w-full rounded-md border border-border bg-background p-2" />
          </label>
        )}
        <div className="flex justify-end gap-2">
          <Button type="button" variant="ghost" disabled={publishing} onClick={onClose}>Cancel</Button>
          <Button type="submit" disabled={publishing || !assessment.success}>
            {publishing ? <span role="status" className="inline-flex items-center gap-2"><Loader2 aria-hidden className="size-4 animate-spin" />Publishing…</span> : 'Confirm and publish'}
          </Button>
        </div>
      </form>
    </Modal>
  );
}
