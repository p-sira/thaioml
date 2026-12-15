export type ArticleComparisonBase = 'published' | 'reviewed';

export interface ArticleComparison {
  body: string;
  title?: string;
  reviewedAt?: string;
}

export interface ArticleRevision {
  version: number;
  date: string;
}

export interface ArticleRevisionPage {
  revisions: ArticleRevision[];
  hasMore: boolean;
}
