export type ArticleComparisonBase = 'published' | 'reviewed' | 'latest';

export interface ArticleComparison {
  body: string;
  title?: string;
  reviewedAt?: string;
  /** Authorizes image reads from this exact, server-selected revision. */
  mediaRevision?: string;
}

export interface ArticleRevision {
  version: number;
  date: string;
}

export interface ArticleRevisionPage {
  revisions: ArticleRevision[];
  hasMore: boolean;
}
