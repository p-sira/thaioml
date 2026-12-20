import 'server-only';
import { z } from 'zod';
import { editorialUserId } from './editorial-access';
import { certificateId, evidenceArticle } from './certificate-policy';
import { certificateDigest, certificateTime, verifyCertificateChain, type ApprovalPayload } from './certificate-signatures';
import { drawnSignature, handwrittenSignature, signatureImage } from './handwritten-signature';
import { getOctokit, getEditorialStore, readFile } from './studio-git-store';

const accountId = z.string().regex(editorialUserId);
const recordSchema = z.strictObject({
  version: z.literal(1),
  recipientId: accountId,
  issued: z.boolean(),
  salt: z.string().regex(certificateId),
  evidence: z.array(evidenceArticle),
  approvals: z.array(z.strictObject({ userId: accountId, jws: z.string().max(10000),
    handwritten: handwrittenSignature.optional() })).min(1).max(2),
  revocation: z.strictObject({ userId: accountId, at: certificateTime }).optional(),
});
export type CertificateRecord = z.infer<typeof recordSchema>;

export function certificateCommitment(record: Pick<CertificateRecord, 'salt' | 'recipientId' | 'evidence'>, signerId: string) {
  return certificateDigest([record.salt, record.recipientId, record.evidence, signerId]);
}

export function certificatePath(id: string) {
  if (!certificateId.test(id)) throw new Error('Invalid certificate ID.');
  return `certificates/${id}.json`;
}

type CertificateSource = { octokit: ReturnType<typeof getOctokit>;
  repository: Awaited<ReturnType<typeof getEditorialStore>>['repository']; head: string };

async function currentSource() {
  const octokit = getOctokit();
  const { repository, sha: head } = await getEditorialStore(octokit);
  return { octokit, repository, head };
}

export function savedSignaturePath(userId: string) {
  return `certificate-signatures/${certificateDigest(userId)}.json`;
}

const savedSignature = z.discriminatedUnion('version', [
  z.strictObject({ version: z.literal(1), userId: accountId, strokes: drawnSignature }),
  z.strictObject({ version: z.literal(2), userId: accountId, image: signatureImage }),
]);

export async function readSavedSignature(userId: string, source?: CertificateSource) {
  const { octokit, repository, head } = source ?? await currentSource();
  const file = await readFile(octokit, repository, savedSignaturePath(userId), head);
  if (!file) return null;
  const record = savedSignature.parse(JSON.parse(file.content));
  if (record.userId !== userId) throw new Error('Invalid saved signature account.');
  return { signature: record.version === 1 ? record.strokes : record.image, revision: file.sha };
}

export async function readCertificate(id: string, source?: CertificateSource, issuedOnly = false) {
  if (!certificateId.test(id)) return null;
  source ??= await currentSource();
  const file = await readFile(source.octokit, source.repository, certificatePath(id), source.head);
  if (!file) return null;
  const record = recordSchema.parse(JSON.parse(file.content));
  if (issuedOnly && !record.issued) return null;
  const signatures = record.approvals.map(item => item.jws);
  const chain = await verifyCertificateChain(signatures);
  const issuedAt = chain.at(-1)?.issuedAt ?? null;
  const signers = new Set(record.approvals.map(item => item.userId));
  if (record.issued !== Boolean(issuedAt) || signers.size !== signatures.length || signers.has(record.recipientId) ||
      chain.some((approval, index) => {
        const { userId, handwritten } = record.approvals[index];
        return approval.id !== id || approval.commitment !== certificateCommitment(record, userId) ||
          approval.handwrittenSignatureHash !== (handwritten && certificateDigest(handwritten));
      }) ||
      (record.revocation && (!issuedAt || record.revocation.at < issuedAt))) {
    throw new Error('Invalid certificate record.');
  }
  return { record, chain, issuedAt, award: chain[0].award, signatures };
}

export function publicCertificate(certificate: NonNullable<Awaited<ReturnType<typeof readCertificate>>>) {
  if (!certificate.issuedAt) return null;
  return {
    id: certificate.chain[0].id,
    award: certificate.award,
    signers: certificate.chain.map(({ signer }: ApprovalPayload) => signer),
    issuedAt: certificate.issuedAt,
    status: certificate.record.revocation ? 'Revoked' as const : 'Verified' as const,
    approvals: certificate.signatures,
  };
}
