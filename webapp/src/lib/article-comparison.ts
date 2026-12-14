export type ArticleComparisonBase = 'published' | 'reviewed';

export interface ArticleComparison {
  body: string;
  title?: string;
  reviewedAt?: string;
}
