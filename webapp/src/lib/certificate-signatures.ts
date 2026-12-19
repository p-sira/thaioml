import { createHash } from 'node:crypto';
import { z } from 'zod';
import { approvalCount, certificateAward, certificateId, signerRank, validApprovalRank } from './certificate-policy';

const digest = z.string().regex(/^[A-Za-z0-9_-]{43}$/);
export const certificateTime = z.iso.datetime();
const approvalPayload = z.strictObject({
  version: z.literal(1),
  id: z.string().regex(certificateId),
  award: certificateAward,
  signer: z.strictObject({ name: z.string().min(1).max(256), rank: signerRank }),
  approvedAt: certificateTime,
  issuedAt: certificateTime.nullable(),
  previous: digest.nullable(),
  commitment: digest,
  handwrittenSignatureHash: digest.optional(),
});
export type ApprovalPayload = z.infer<typeof approvalPayload>;
const header = z.strictObject({ alg: z.literal('ES256'), typ: z.literal('thaioml-certificate+jws'), kid: z.string().regex(/^[A-Za-z0-9_-]{1,80}$/) });
const coordinate = digest;
const publicKey = z.strictObject({
  kty: z.literal('EC'), crv: z.literal('P-256'), kid: header.shape.kid,
  x: coordinate, y: coordinate,
});
const privateKey = publicKey.extend({ d: coordinate });

export function trustedCertificateKeys(configuration = process.env.THAIOML_CERTIFICATE_PUBLIC_KEYS) {
  const keys = z.object({ keys: z.array(publicKey) }).parse(JSON.parse(configuration || '{"keys":[]}')).keys;
  if (new Set(keys.map(key => key.kid)).size !== keys.length) throw new Error('Duplicate certificate key ID.');
  return keys;
}

const curve = { name: 'ECDSA', namedCurve: 'P-256' };
const algorithm = { name: 'ECDSA', hash: 'SHA-256' };
const encode = (value: unknown) => Buffer.from(JSON.stringify(value)).toString('base64url');
const decode = (value: string): unknown => JSON.parse(Buffer.from(value, 'base64url').toString('utf8'));
export const certificateDigest = (value: unknown) => createHash('sha256').update(JSON.stringify(value)).digest('base64url');

export async function verifyApproval(jws: string, keys = trustedCertificateKeys()) {
  if (!/^[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]{86}$/.test(jws)) throw new Error('Invalid certificate signature.');
  const [protectedHeader, payload, signature] = jws.split('.');
  const { kid } = header.parse(decode(protectedHeader));
  const jwk = keys.find(key => key.kid === kid);
  if (!jwk) throw new Error('Unknown certificate key.');
  const key = await crypto.subtle.importKey('jwk', jwk, curve, false, ['verify']);
  const bytes = Buffer.from(signature, 'base64url');
  if (bytes.toString('base64url') !== signature ||
      !await crypto.subtle.verify(algorithm, key, bytes, Buffer.from(`${protectedHeader}.${payload}`))) {
    throw new Error('Invalid certificate signature.');
  }
  return approvalPayload.parse(decode(payload));
}

export async function certificateSigningKey(configuration = process.env.THAIOML_CERTIFICATE_SIGNING_KEY,
  keys = trustedCertificateKeys()) {
  if (!configuration) throw new Error('Certificate signing is disabled.');
  const jwk = privateKey.parse(JSON.parse(configuration));
  const trusted = keys.find(key => key.kid === jwk.kid && key.x === jwk.x && key.y === jwk.y);
  if (!trusted) throw new Error('The certificate signing key is untrusted.');
  const [key, verificationKey] = await Promise.all([
    crypto.subtle.importKey('jwk', jwk, curve, false, ['sign']),
    crypto.subtle.importKey('jwk', trusted, curve, false, ['verify']),
  ]);
  const challenge = Buffer.from('ThaiOML certificate signer check');
  const proof = await crypto.subtle.sign(algorithm, key, challenge);
  if (!await crypto.subtle.verify(algorithm, verificationKey, proof, challenge)) throw new Error('Mismatched certificate signing key.');
  return { key, kid: jwk.kid };
}

export async function signApproval(payload: ApprovalPayload, { key, kid }: Awaited<ReturnType<typeof certificateSigningKey>>) {
  const input = `${encode({ alg: 'ES256', typ: 'thaioml-certificate+jws', kid })}.${encode(approvalPayload.parse(payload))}`;
  const signature = await crypto.subtle.sign(algorithm, key, Buffer.from(input));
  return `${input}.${Buffer.from(signature).toString('base64url')}`;
}

export async function verifyCertificateChain(jws: readonly string[], keys = trustedCertificateKeys()) {
  if (jws.length < 1 || jws.length > 2) throw new Error('Invalid approval count.');
  const approvals = await Promise.all(jws.map(value => verifyApproval(value, keys)));
  const [first] = approvals;
  if (approvals.length > approvalCount(first.award.request)) throw new Error('Invalid approval count.');
  for (const [index, approval] of approvals.entries()) {
    const previous = approvals[index - 1];
    const final = index + 1 === approvalCount(first.award.request);
    if (approval.id !== first.id || certificateDigest(approval.award) !== certificateDigest(first.award) ||
        approval.previous !== (previous ? certificateDigest(jws[index - 1]) : null) ||
        approval.issuedAt !== (final ? approval.approvedAt : null) ||
        (previous && approval.approvedAt < previous.approvedAt) ||
        !validApprovalRank(first.award.request, approval.signer.rank, previous?.signer.rank)) {
      throw new Error('Invalid certificate approval chain.');
    }
  }
  return approvals;
}
