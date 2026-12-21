import { z } from 'zod';
import { ArticleInputError } from './article-input-error';
import { renamedArticles } from './renamed-articles';

export const libraryRedirectsPath = 'redirects.json';
export const libraryRedirectLimit = 500;

const articleSlug = '[A-Za-z0-9][A-Za-z0-9_-]{0,159}';
const conceptId = '[0-9]{6,18}';
const section = '(?:#[a-z0-9][a-z0-9_-]{0,159})?';

function redirectRule(identifier: string) {
  return z.strictObject({
    from: z.string().trim().regex(new RegExp(`^${identifier}$`)),
    to: z.string().trim().regex(new RegExp(`^${identifier}${section}$`)),
  });
}

const term = z.string().trim().min(1).refine(value =>
  new Blob([JSON.stringify(value)]).size <= 512);
const conceptRule = redirectRule(conceptId).extend({ fromTerm: term, toTerm: term });
const rules = {
  articles: redirectRule(articleSlug),
  concepts: conceptRule.partial({ fromTerm: true, toTerm: true }),
};
const schema = z.strictObject({
  articles: z.array(rules.articles).max(libraryRedirectLimit),
  concepts: z.array(rules.concepts).max(libraryRedirectLimit),
});
export type LibraryRedirects = z.infer<typeof schema>;

export function parseLibraryRedirectRule(group: keyof LibraryRedirects, input: unknown) {
  return (group === 'concepts' ? conceptRule : rules.articles).safeParse(input);
}

export const defaultLibraryRedirects: LibraryRedirects = {
  articles: Object.entries(renamedArticles).map(([from, to]) => ({ from, to })),
  concepts: [{
    from: '244261004',
    to: '7832008',
    fromTerm: 'Structure of abdominal visceral artery (body structure)',
    toTerm: 'Abdominal aorta structure (body structure)',
  }],
};

export function redirectDestination(to: string) {
  const [target, section] = to.split('#');
  return { target, fragment: section ? `#${section}` : '' };
}

export function parseLibraryRedirects(input: unknown): LibraryRedirects {
  const parsed = schema.safeParse(input);
  if (!parsed.success) {
    throw new ArticleInputError('Enter valid article slugs, SNOMED CT IDs and terms. A destination can end with a section such as #ascending-colon.');
  }
  for (const list of Object.values(parsed.data)) {
    const sources = new Set<string>();
    for (const { from } of list) {
      if (sources.has(from)) throw new ArticleInputError(`Source ${from} can have only one redirect.`);
      sources.add(from);
    }
    for (const { from, to } of list) {
      if (sources.has(redirectDestination(to).target)) {
        throw new ArticleInputError(`Redirect ${from} must point directly to its final destination.`);
      }
    }
  }
  return parsed.data;
}
