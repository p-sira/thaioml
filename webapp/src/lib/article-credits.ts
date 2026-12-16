import type { ProfileCredentials } from './user-profile';
import { contributorIds } from './editorial';

interface ArticleCreditMetadata {
  ai_assistance?: unknown;
  ai_assisted?: unknown;
  authors?: unknown;
  student_reviewers?: unknown;
  reviewers?: unknown;
  reviewer_qualifications?: Record<string, ProfileCredentials>;
  editors?: unknown;
  last_medical_review?: unknown;
  contributor_names?: Record<string, string>;
}

/** Public credit fields are completed contributions; assignment fields are intentionally excluded. */
export function getArticleCredits(metadata: ArticleCreditMetadata) {
  const authors = contributorIds(metadata.authors);
  const authorIds = new Set(authors);
  const independent = (value: unknown) => contributorIds(value).filter(id => !authorIds.has(id));
  const reviewers = independent(metadata.reviewers);
  const lastMedicalReview = metadata.last_medical_review;
  return {
    authors,
    student_reviewers: independent(metadata.student_reviewers),
    reviewers,
    editors: contributorIds(metadata.editors),
    last_medical_review: reviewers.length && typeof lastMedicalReview === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(lastMedicalReview)
      ? lastMedicalReview
      : undefined,
  };
}
