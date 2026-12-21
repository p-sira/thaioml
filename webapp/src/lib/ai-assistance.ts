export const aiAssistanceValues = ['none', 'assisted', 'ai_drafted', 'ai_generated', 'unknown'] as const;
export type AiAssistance = typeof aiAssistanceValues[number];

export const aiAssistanceLabels: Record<AiAssistance, string> = {
  none: 'No substantive AI assistance',
  assisted: 'AI assistance',
  ai_drafted: 'AI contributed to drafting or synthesis',
  ai_generated: 'Initial draft generated entirely by AI',
  unknown: 'Not documented',
};

export function isAiAssistance(value: unknown): value is AiAssistance {
  return aiAssistanceValues.some(option => option === value);
}

export function aiAssistanceDeclaration(data: Record<string, unknown>): AiAssistance {
  const value = data.ai_assistance;
  if (isAiAssistance(value)) return value;
  if (typeof value === 'string' && value.trim()) {
    return /draft|synthesi[sz]/i.test(value) ? 'ai_drafted' : 'assisted';
  }
  if (data.ai_assisted === true) return 'assisted';
  if (data.ai_assisted === false) return 'none';
  return 'unknown';
}

export function normalizeAiAssistance(data: Record<string, unknown>): Record<string, unknown> {
  const next: Record<string, unknown> = { ...data, ai_assistance: aiAssistanceDeclaration(data) };
  delete next.ai_assisted;
  return next;
}

export function aiAssistanceDisclosure(value: AiAssistance, hasAuthors: boolean): string {
  const responsibility = hasAuthors ? ' The credited authors are responsible for the final content, including verification and necessary revisions.' : '';
  switch (value) {
    case 'none': return 'No substantive AI assistance declared.';
    case 'assisted': return 'AI contributed to the development of this article.' + responsibility;
    case 'ai_drafted': return 'AI contributed to initial drafting or evidence synthesis.' + responsibility;
    case 'ai_generated': return hasAuthors
      ? 'AI generated the entire initial draft.' + responsibility
      : 'thaiomlbot generated this article entirely using AI. It was published without human verification or medical review.';
    case 'unknown': return 'AI assistance not documented.';
  }
}
