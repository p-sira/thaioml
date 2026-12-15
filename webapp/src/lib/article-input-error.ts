/** Deliberate validation failures whose messages are safe to display to an editor. */
export class ArticleInputError extends Error {
  override name = 'ArticleInputError';

  constructor(message: string, readonly httpStatus?: number) {
    super(message);
  }
}

export class ArticleRevisionChangedError extends ArticleInputError {
  constructor(readonly revision: 'article' | 'publication' = 'article') {
    super((revision === 'publication' ? 'The published article' : 'This article') + ' has changed since you opened it. Review the latest version before saving. Copy any unsaved edits if browser storage is unavailable. Reload to apply your edits to the latest version.', 409);
  }
}
