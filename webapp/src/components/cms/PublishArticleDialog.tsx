"use client";

import { useMemo, useState } from 'react';
import { Button } from '@/components/ui/Button';
import { Modal } from '@/components/ui/Modal';
import { articleBodyWordCount } from '@/lib/article-word-count';
import type { ArticleDocument } from '@/lib/article-document';
import { authorContributionAssessment, authorContributionLevels, wordCountContribution, type AuthorContributionAssessment } from '@/lib/author-contribution';

export function PublishArticleDialog({ article, onClose, onConfirm }: {
  article: ArticleDocument;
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
    <Modal title="Publish article" description="Choose the article’s authorship weight based on the scope and coverage of this revision." onClose={onClose}>
      <form className="space-y-4 p-5" onSubmit={event => {
        event.preventDefault();
        if (assessment.success) onConfirm(assessment.data);
      }}>
        <p id="publication-word-count" className="text-foreground-muted">
          The saved revision has {words} readable body words. The default weight is {defaultWeight}.
        </p>
        <label className="block space-y-1">
          <span className="font-medium">Significant contributions</span>
          <select data-dialog-focus required value={weight} onChange={event => setWeight(event.target.value)}
            aria-describedby="publication-word-count"
            className="w-full rounded-md border border-border bg-background p-2">
            {authorContributionLevels.map(level => (
              <option key={level.weight} value={level.weight}>{level.weight} · {level.scope}</option>
            ))}
          </select>
        </label>
        {needsRationale && (
          <label className="block space-y-1">
            <span className="font-medium">Rationale</span>
            <textarea required maxLength={500} rows={3} value={rationale} onChange={event => setRationale(event.target.value)}
              placeholder="Describe the substantial areas this article covers."
              className="w-full rounded-md border border-border bg-background p-2" />
          </label>
        )}
        <div className="flex justify-end gap-2">
          <Button type="button" variant="ghost" onClick={onClose}>Cancel</Button>
          <Button type="submit" disabled={!assessment.success}>Confirm and publish</Button>
        </div>
      </form>
    </Modal>
  );
}
