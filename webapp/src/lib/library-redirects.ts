import { z } from 'zod';
import { ArticleInputError } from './article-input-error';
import { renamedArticles } from './renamed-articles';

export const libraryRedirectsPath = 'redirects.json';

const articleSlug = '[A-Za-z0-9][A-Za-z0-9_-]{0,159}';
const conceptId = '[0-9]{6,18}';
const section = '(?:#[a-z0-9][a-z0-9_-]{0,159})?';

function redirectList(identifier: string) {
  return z.array(z.strictObject({
    from: z.string().trim().regex(new RegExp(`^${identifier}$`)),
    to: z.string().trim().regex(new RegExp(`^${identifier}${section}$`)),
  })).max(500);
}

const schema = z.strictObject({ articles: redirectList(articleSlug), concepts: redirectList(conceptId) });
export type LibraryRedirects = z.infer<typeof schema>;

export const defaultLibraryRedirects: LibraryRedirects = {
  articles: Object.entries(renamedArticles).map(([from, to]) => ({ from, to })),
  concepts: [{ from: '244261004', to: '7832008' }],
};

export function redirectDestination(to: string) {
  const [target, section] = to.split('#');
  return { target, fragment: section ? `#${section}` : '' };
}

export function parseLibraryRedirects(input: unknown): LibraryRedirects {
  const parsed = schema.safeParse(input);
  if (!parsed.success) {
    throw new ArticleInputError('Enter valid article slugs or SNOMED CT IDs. A destination can end with a section such as #ascending-colon.');
  }
  for (const rules of Object.values(parsed.data)) {
    const sources = new Set(rules.map(rule => rule.from));
    if (sources.size !== rules.length) throw new ArticleInputError('Each source can have only one redirect.');
    for (const { from, to } of rules) {
      if (sources.has(redirectDestination(to).target)) {
        throw new ArticleInputError(`Redirect ${from} must point directly to its final destination.`);
      }
    }
  }
  return parsed.data;
}
