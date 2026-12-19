import { z } from 'zod';

export const authorContributionLevels = [
  { weight: 0, scope: 'Definition or very minor structure' },
  { weight: 0.5, scope: 'Narrow topic with useful standalone coverage' },
  { weight: 1, scope: 'Complete coverage of a focused topic' },
  { weight: 2, scope: 'Broad topic with several substantial subtopics' },
  { weight: 3, scope: 'Exceptional breadth and depth across multiple areas' },
] as const;

export const authorContributionWeight = z.literal(authorContributionLevels.map(level => level.weight));
export const authorContributionAssessment = z.object({
  weight: authorContributionWeight,
  rationale: z.string().trim().min(1).max(500).optional(),
}).refine(({ weight, rationale }) => weight < 2 || Boolean(rationale), {
  path: ['rationale'],
  message: 'Explain the coverage that supports a weight of 2 or 3.',
});

export type AuthorContributionAssessment = z.infer<typeof authorContributionAssessment>;
export interface ArticlePublicationOptions {
  authorContribution: AuthorContributionAssessment;
  override?: boolean;
}

export function wordCountContribution(words: unknown) {
  if (typeof words !== 'number' || !Number.isSafeInteger(words) || words < 100) return 0;
  return words >= 150 ? 1 : 0.5;
}
