/** Deliberate validation failures whose messages are safe to display to an editor. */
export class ArticleInputError extends Error {
  override name = 'ArticleInputError';

  constructor(message: string, readonly httpStatus?: number) {
    super(message);
  }
}
