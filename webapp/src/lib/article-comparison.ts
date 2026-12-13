export type ArticleComparisonBase = 'published' | 'reviewed';

export interface ArticleComparison {
  body: string;
  reviewedAt?: string;
}
