import 'server-only';
import { createHmac, randomUUID, timingSafeEqual } from 'node:crypto';
import { auth, clerkClient, type User } from '@clerk/nextjs/server';
import { ArticleInputError } from './article-input-error';
import { editorialActor } from './editorial-access';
import {
  approvalCount, canRevokeCertificate, canUseCertificates, certificateAward, certificateId, certificateSelection,
  eligibleRanks, qualifyingArticles, recipientEligible, signerRank, type SignerRank,
} from './certificate-policy';
import { certificateCommitment, certificatePath, readCertificate, readSavedSignature, savedSignaturePath, type CertificateRecord } from './certificate-store';
import { certificateDigest, certificateSigningKey, signApproval } from './certificate-signatures';
import { editorialBranch, githubToken } from './github-config';
import { handwrittenSignature } from './handwritten-signature';
import { commitFiles, EditorialWriteUnconfirmedError, type GitChange } from './github-media';
import { upstreamStatus } from './github-query';
import { commitIdentity, retryEditorialWrite } from './studio-github';
import catalog from '../../public/studio-articles.json';

const denied = () => new ArticleInputError('Your account does not have permission for this certificate.', 403);
const restart = () => new ArticleInputError('The signer’s authority, recipient’s eligibility, or published evidence has changed. Start a new certificate request.', 409);
const displayName = (user: User) => (user.fullName || user.username || '').trim();
type Selection = typeof certificateSelection._output;
type WriteContext = Parameters<Parameters<typeof retryEditorialWrite>[1]>[0];

async function account(id: string) {
  const client = await clerkClient();
  return client.users.getUser(id).catch(error => {
    if (upstreamStatus(error) === 404) return null;
    throw error;
  });
}

export async function certificateUser() {
  if (process.env.NEXT_PUBLIC_CLERK_ENABLED === 'false') throw denied();
  const { userId } = await auth();
  if (!userId) throw new ArticleInputError('Sign in to use Studio certificates.', 401);
  const user = await account(userId);
  if (!user) throw denied();
  const actor = editorialActor(user.id, user.publicMetadata);
  if (!canUseCertificates(actor.roles)) throw denied();
  return { user, actor };
}

async function signingKey() {
  try {
    return await certificateSigningKey();
  } catch {
    throw new ArticleInputError('Certificate signing is unavailable. Contact a ThaiOML administrator.', 503);
  }
}

async function candidate(selection: Selection) {
  const { recipientId, request } = selection;
  const recipient = await account(recipientId);
  if (!recipient) throw new ArticleInputError('The recipient account is unavailable.');
  const award = certificateAward.safeParse({ recipient: displayName(recipient), request });
  if (!award.success) throw new ArticleInputError('The recipient needs a valid name on their account.');
  const evidence = qualifyingArticles(catalog, recipientId, request);
  return { recipientId, award: award.data, evidence,
    eligible: recipientEligible(editorialActor(recipientId, recipient.publicMetadata), request, evidence) };
}

function previewToken(id: string, signerId: string, value: Awaited<ReturnType<typeof candidate>>) {
  return createHmac('sha256', githubToken()).update(JSON.stringify(['certificate-preview-v1', id, signerId, value])).digest('hex');
}

export async function searchCertificateRecipients(query: string) {
  const { user } = await certificateUser();
  if (typeof query !== 'string' || !query.trim() || query.length > 100) throw new ArticleInputError('Enter a name or username of up to 100 characters.');
  const client = await clerkClient();
  const { data, totalCount } = await client.users.getUserList({ query: query.trim(), limit: 20 });
  return { recipients: data.filter(result => result.id !== user.id && displayName(result)).map(result =>
    ({ id: result.id, name: displayName(result), username: result.username })), more: totalCount > data.length };
}

export async function previewCertificate(input: unknown) {
  const { actor } = await certificateUser();
  const selection = certificateSelection.safeParse(input);
  if (!selection.success) throw new ArticleInputError('Select a recipient, certificate type, and applicable scope or tier.');
  const value = await candidate(selection.data);
  const id = randomUUID();
  const ranks = eligibleRanks(actor, value.recipientId, value.award.request, value.evidence);
  return { id, ...value, ranks, token: previewToken(id, actor.userId, value) };
}

async function saveFile(context: WriteContext, change: GitChange, message: string) {
  const { octokit, repository, head, user } = context;
  const { data: parent } = await octokit.rest.git.getCommit({ ...repository, commit_sha: head });
  await commitFiles(octokit, repository, editorialBranch, { head, baseTree: parent.tree.sha },
    [change], message, commitIdentity(user), async () => []);
}

function save(context: WriteContext, id: string, record: CertificateRecord, message: string) {
  return saveFile(context, { path: certificatePath(id), content: JSON.stringify(record) + '\n' }, message);
}

async function addApproval(context: WriteContext, id: string, record: CertificateRecord, award: Awaited<ReturnType<typeof candidate>>['award'],
  rank: SignerRank, prior?: string, priorTime?: string) {
  const signature = await readSavedSignature(context.actor.userId, context);
  if (!signature) throw new ArticleInputError('Save your handwritten signature in Signature settings before approving.');
  const handwritten = signature.signature;
  const key = await signingKey();
  const name = displayName(context.user);
  if (!name || name.length > 256) throw new ArticleInputError('Set a valid name on your Clerk account before approving.');
  const approvedAt = new Date(Math.max(Date.now(), priorTime ? Date.parse(priorTime) : 0)).toISOString();
  const issuedAt = prior || approvalCount(award.request) === 1 ? approvedAt : null;
  const jws = await signApproval({ version: 1, id, award, signer: { name, rank }, approvedAt, issuedAt,
    previous: prior ? certificateDigest(prior) : null, commitment: certificateCommitment(record, context.actor.userId),
    handwrittenSignatureHash: certificateDigest(handwritten) }, key);
  record.issued = Boolean(issuedAt);
  record.approvals.push({ userId: context.actor.userId, jws, handwritten });
  await save(context, id, record, issuedAt ? 'Issue ThaiOML certificate' : 'Approve ThaiOML certificate');
}

function write<T>(operation: string, run: (context: WriteContext) => Promise<T>) {
  return retryEditorialWrite(operation, run, undefined, undefined, certificateUser).catch(error => {
    if (error instanceof EditorialWriteUnconfirmedError) {
      throw new ArticleInputError('Git could not confirm the write. Retry the same submission to recover its result.', 503);
    }
    throw error;
  });
}

export async function approveCertificatePreview(id: string, input: unknown, token: string, requestedRank: unknown) {
  const selection = certificateSelection.safeParse(input);
  const rank = signerRank.safeParse(requestedRank);
  if (!selection.success || !rank.success || !certificateId.test(id) || !/^[a-f0-9]{64}$/.test(token)) throw denied();
  return write('certificate approval', async context => {
    const existing = await readCertificate(id, context);
    if (existing) {
      if (existing.record.approvals[0].userId !== context.actor.userId) throw denied();
      return id;
    }
    const value = await candidate(selection.data);
    if (!timingSafeEqual(Buffer.from(token, 'hex'), Buffer.from(previewToken(id, context.actor.userId, value), 'hex')) || !value.eligible) throw restart();
    if (!eligibleRanks(context.actor, value.recipientId, value.award.request, value.evidence).includes(rank.data)) throw denied();
    await addApproval(context, id, { version: 1, issued: false, recipientId: value.recipientId, salt: randomUUID(),
      evidence: value.evidence, approvals: [] }, value.award, rank.data);
    return id;
  });
}

type StoredCertificate = NonNullable<Awaited<ReturnType<typeof readCertificate>>>;

async function recheckPending(certificate: StoredCertificate) {
  const { record, award, chain } = certificate;
  const [recipient, firstSigner] = await Promise.all([account(record.recipientId), account(record.approvals[0].userId)]);
  const current = new Map(qualifyingArticles(catalog, record.recipientId, award.request).map(article => [article.path, article]));
  const evidence = record.evidence.flatMap(article => {
    const match = current.get(article.path);
    if (!match || (match.credit ?? 0) < (article.credit ?? 1)) return [];
    const divisions = article.divisions.filter(division =>
      match.divisions.some(currentDivision => currentDivision.toLowerCase() === division.toLowerCase()));
    return [{ ...article, divisions }];
  });
  if (!recipient || !firstSigner || evidence.length !== record.evidence.length ||
      !recipientEligible(editorialActor(recipient.id, recipient.publicMetadata), award.request, evidence) ||
      !eligibleRanks(editorialActor(firstSigner.id, firstSigner.publicMetadata), record.recipientId, award.request, evidence).includes(chain[0].signer.rank)) throw restart();
  return evidence;
}

export async function cosignCertificate(id: string, requestedRank: unknown) {
  const rank = signerRank.safeParse(requestedRank);
  if (!rank.success || !certificateId.test(id)) throw denied();
  return write('certificate cosignature', async context => {
    const certificate = await readCertificate(id, context);
    if (!certificate) throw denied();
    const { record, award, chain, signatures } = certificate;
    if (record.approvals[1]?.userId === context.actor.userId) return id;
    const previous = { userId: record.approvals[0].userId, rank: chain[0].signer.rank };
    if (certificate.issuedAt || !eligibleRanks(context.actor, record.recipientId, award.request, record.evidence, previous).includes(rank.data)) throw denied();
    const evidence = await recheckPending(certificate);
    if (!eligibleRanks(context.actor, record.recipientId, award.request, evidence, previous).includes(rank.data)) throw restart();
    await addApproval(context, id, record, award, rank.data, signatures[0], chain[0].approvedAt);
    return id;
  });
}

export async function revokeCertificate(id: string) {
  if (!certificateId.test(id)) throw denied();
  return write('certificate revocation', async context => {
    const certificate = await readCertificate(id, context);
    if (!certificate?.issuedAt || !canRevokeCertificate(context.actor.roles, certificate.award.request)) throw denied();
    if (!certificate.record.revocation) {
      certificate.record.revocation = { userId: context.actor.userId,
        at: new Date(Math.max(Date.now(), Date.parse(certificate.issuedAt))).toISOString() };
      await save(context, id, certificate.record, 'Revoke ThaiOML certificate');
    }
    return id;
  });
}

export async function openStudioCertificate(id: string) {
  const { actor } = await certificateUser();
  const certificate = await readCertificate(id);
  if (!certificate) return null;
  const { record, award, chain, issuedAt } = certificate;
  const ranks = issuedAt ? [] : eligibleRanks(actor, record.recipientId, award.request, record.evidence,
    { userId: record.approvals[0].userId, rank: chain[0].signer.rank });
  const canRevoke = Boolean(issuedAt && canRevokeCertificate(actor.roles, award.request));
  if (!canRevoke && !ranks.length && !record.approvals.some(approval => approval.userId === actor.userId)) return null;
  return { award, issuedAt, revoked: Boolean(record.revocation), canRevoke, ranks,
    signers: chain.map(approval => approval.signer), evidence: record.evidence };
}

export async function openSignatureSettings() {
  const { actor } = await certificateUser();
  return readSavedSignature(actor.userId);
}

export async function updateSavedSignature(input: unknown, expectedRevision: unknown) {
  if (expectedRevision !== null && (typeof expectedRevision !== 'string' || !/^[a-f0-9]{40}$/.test(expectedRevision))) {
    throw new ArticleInputError('Reload Signature settings before saving.');
  }
  const parsed = handwrittenSignature.nullable().safeParse(input);
  if (!parsed.success) throw new ArticleInputError('Draw a signature within the pad limits or crop a valid signature image before saving.');
  return write('certificate signature settings', async context => {
    const { userId } = context.actor;
    const current = await readSavedSignature(userId, context);
    if (certificateDigest(current?.signature ?? null) === certificateDigest(parsed.data)) return true;
    if ((current?.revision ?? null) !== expectedRevision) {
      throw new ArticleInputError('Your saved signature has changed. Reload Signature settings and try again.', 409);
    }
    const path = savedSignaturePath(userId);
    const value = parsed.data;
    const record = Array.isArray(value) ? { version: 1, userId, strokes: value } :
      value && { version: 2, userId, image: value };
    const change = record ? { path, content: JSON.stringify(record) + '\n' } : { path, bytes: null };
    await saveFile(context, change, parsed.data ? 'Save Studio handwritten signature' : 'Remove Studio handwritten signature');
    return true;
  });
}
