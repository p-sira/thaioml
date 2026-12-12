/** Number of article summaries displayed at a time in library and Studio lists. */
export const ARTICLE_PAGE_SIZE = 10;

export function paginationPageNumbers(page: number, total: number): (number | 'start-gap' | 'end-gap')[] {
  const numbers = [...new Set([1, page - 1, page, page + 1, total].filter(value => value >= 1 && value <= total))].sort((a, b) => a - b);
  const result: (number | 'start-gap' | 'end-gap')[] = [];
  for (const value of numbers) {
    const previous = result.at(-1);
    if (typeof previous === 'number' && value - previous === 2) result.push(previous + 1);
    else if (typeof previous === 'number' && value - previous > 2) result.push(value <= page ? 'start-gap' : 'end-gap');
    result.push(value);
  }
  return result;
}
