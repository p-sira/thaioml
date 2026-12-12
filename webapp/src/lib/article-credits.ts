interface ArticleCreditMetadata {
  authors?: unknown;
  student_reviewers?: unknown;
  reviewers?: unknown;
  editors?: unknown;
  last_medical_review?: unknown;
}

function usernames(value: unknown): string[] {
  if (!Array.isArray(value)) return [];
  const unique = new Map<string, string>();
  for (const username of value) {
    if (typeof username !== 'string' || !/^[\w.-]+$/.test(username) || username === '.' || username === '..') continue;
    const key = username.toLowerCase();
    if (!unique.has(key)) unique.set(key, username);
  }
  return [...unique.values()];
}

/** Public credit fields are completed contributions; assignment fields are intentionally excluded. */
export function getArticleCredits(metadata: ArticleCreditMetadata) {
  const authors = usernames(metadata.authors);
  const authorNames = new Set(authors.map(username => username.toLowerCase()));
  const independent = (value: unknown) => usernames(value).filter(username => !authorNames.has(username.toLowerCase()));
  const reviewers = independent(metadata.reviewers);
  const lastMedicalReview = metadata.last_medical_review;
  return {
    authors,
    student_reviewers: independent(metadata.student_reviewers),
    reviewers,
    editors: usernames(metadata.editors),
    last_medical_review: reviewers.length && typeof lastMedicalReview === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(lastMedicalReview)
      ? lastMedicalReview
      : undefined,
  };
}
