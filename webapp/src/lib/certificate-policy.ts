import { z } from 'zod';
import { editorialUserId, names, type EditorialActor } from './editorial-access';
import { editorialFolderValues } from './editorial-folders';
import { editorialDivisions, editorialSectionDivisions } from './editorial-taxonomy';
import { authorContributionWeight, wordCountContribution } from './author-contribution';

export const certificateId = /^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/;

export const certificateTypes = {
  editor_in_chief: 'Editor-in-Chief',
  division_editor: 'Division Editor',
  section_editor: 'Section Editor',
  author_overall: 'Author, overall',
  author_section: 'Author, section',
};

export const certificateTiers = {
  bronze: { label: 'Bronze', minimum: 5 },
  silver: { label: 'Silver', minimum: 15 },
  gold: { label: 'Gold', minimum: 30 },
};

const scope = z.string().trim().min(1).max(256);
const tier = z.enum(['bronze', 'silver', 'gold']);
const request = z.discriminatedUnion('type', [
  z.object({ type: z.literal('editor_in_chief') }),
  z.object({ type: z.literal('division_editor'), scope }),
  z.object({ type: z.literal('section_editor'), scope }),
  z.object({ type: z.literal('author_overall'), tier }),
  z.object({ type: z.literal('author_section'), scope, tier }),
]);
function currentScope(award: z.infer<typeof request>) {
  if (award.type === 'division_editor') return editorialDivisions.has(award.scope);
  if (award.type === 'section_editor' || award.type === 'author_section') return editorialSectionDivisions.has(award.scope);
  return true;
}

export const certificateSelection = z.object({ recipientId: z.string().regex(editorialUserId), request: request.refine(currentScope) });
export const certificateAward = z.object({ recipient: z.string().trim().min(1).max(256), request });
export type CertificateAward = z.infer<typeof certificateAward>;
export type CertificateRequest = z.infer<typeof request>;

export function certificateSection(scope: string) {
  const separator = scope.indexOf(' / ');
  return separator < 0
    ? { section: scope }
    : { section: scope.slice(separator + 3), division: scope.slice(0, separator) };
}

export function certificateTitle(request: CertificateRequest) {
  if ('tier' in request) return `Author Award: ${certificateTiers[request.tier].label}`;
  const title = certificateTypes[request.type];
  if (request.type === 'section_editor') return `${title} of ${certificateSection(request.scope).section}`;
  if (request.type === 'division_editor') return `${title} of ${request.scope}`;
  return title;
}

export const signerRank = z.enum(['chief_executive', 'editor_in_chief', 'division_editor', 'section_editor']);
export type SignerRank = z.infer<typeof signerRank>;
export const signerTitles = { chief_executive: 'Chief Executive', editor_in_chief: 'Editor-in-Chief',
  division_editor: 'Division Editor', section_editor: 'Section Editor' };
export const canUseCertificates = (roles: readonly string[]) => roles.some(role => signerRank.safeParse(role).success);

export const evidenceArticle = z.object({
  path: z.string().regex(/^articles\/[A-Za-z0-9][A-Za-z0-9_-]*\.md$/),
  title: z.string(),
  divisions: z.array(z.string()),
  credit: z.literal([0.5, 1, 2, 3]).optional(),
});
export type EvidenceArticle = z.infer<typeof evidenceArticle>;

export function contributionTotal(evidence: readonly EvidenceArticle[]) {
  // Issued records predating weighted credit counted each article as one.
  return evidence.reduce((total, article) => total + (article.credit ?? 1), 0);
}

function includes(labels: readonly string[] | undefined, label: string) {
  return labels?.some(value => value.toLowerCase() === label.toLowerCase()) ?? false;
}

export function qualifyingArticles(articles: readonly { path: string; data: Record<string, unknown> }[],
  recipientId: string, award: CertificateRequest): EvidenceArticle[] {
  if (!('tier' in award)) return [];
  const result = new Map<string, EvidenceArticle>();
  for (const { path, data } of articles) {
    if (data.review_status !== 'published' || !names(data.authors).includes(recipientId)) continue;
    const credit = data.authorContributionWeight === undefined ? wordCountContribution(data.bodyWordCount)
      : authorContributionWeight.safeParse(data.authorContributionWeight).data;
    if (!credit) continue;
    const sections = editorialFolderValues(data.editorial_section);
    if (award.type === 'author_section' && !includes(sections, award.scope)) continue;
    const divisions = editorialFolderValues(data.editorial_division);
    for (const [label, parent] of editorialSectionDivisions) {
      if (includes(sections, label) && !includes(divisions, parent)) divisions.push(parent);
    }
    result.set(path, { path, title: String(data.title ?? path), divisions: divisions.sort(), credit });
  }
  return [...result.values()].sort((a, b) => a.path.localeCompare(b.path));
}

export function recipientEligible(recipient: EditorialActor, award: CertificateRequest, evidence: readonly EvidenceArticle[]) {
  if (!currentScope(award)) return false;
  if ('tier' in award) return contributionTotal(evidence) >= certificateTiers[award.tier].minimum;
  if (!recipient.roles.includes(award.type)) return false;
  if (award.type === 'division_editor') return includes(recipient.scope?.divisions, award.scope);
  if (award.type === 'section_editor') return includes(recipient.scope?.sections, award.scope);
  return true;
}

export function approvalCount(award: CertificateRequest) {
  return award.type === 'editor_in_chief' || award.type === 'division_editor' ? 1 : 2;
}

function allowedRanks(award: CertificateRequest, position: number): readonly SignerRank[] {
  switch (award.type) {
    case 'editor_in_chief': return ['chief_executive'];
    case 'division_editor': return ['editor_in_chief'];
    case 'section_editor': return [position === 0 ? 'division_editor' : 'editor_in_chief'];
    case 'author_overall': return ['editor_in_chief', 'division_editor'];
    case 'author_section': return ['editor_in_chief', 'division_editor', 'section_editor'];
  }
}

export function validApprovalRank(award: CertificateRequest, rank: SignerRank, previous?: SignerRank) {
  return rank !== previous && allowedRanks(award, previous ? 1 : 0).includes(rank);
}

export function eligibleRanks(actor: EditorialActor, recipientId: string, award: CertificateRequest,
  evidence: readonly EvidenceArticle[], previous?: { userId: string; rank: SignerRank }) {
  if (actor.userId === recipientId || actor.userId === previous?.userId) return [];
  return allowedRanks(award, previous ? 1 : 0).filter(rank => {
    if (!actor.roles.includes(rank) || rank === previous?.rank) return false;
    if (rank === 'section_editor') return 'scope' in award && includes(actor.scope?.sections, award.scope);
    if (rank !== 'division_editor') return true;
    if (award.type === 'author_overall') {
      return [...editorialDivisions.keys()].some(division => includes(actor.scope?.divisions, division) &&
        evidence.some(article => includes(article.divisions, division)));
    }
    return 'scope' in award && includes(actor.scope?.divisions, editorialSectionDivisions.get(award.scope) ?? award.scope);
  });
}

export function canRevokeCertificate(roles: readonly string[], award: CertificateRequest) {
  return roles.includes('chief_executive') || (award.type !== 'editor_in_chief' && roles.includes('editor_in_chief'));
}
