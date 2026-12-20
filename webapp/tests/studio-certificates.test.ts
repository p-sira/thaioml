/** @jest-environment node */
import { generateKeyPairSync } from 'node:crypto';
import { AsyncLocalStorage } from 'node:async_hooks';
import { auth, clerkClient } from '@clerk/nextjs/server';
import { Octokit } from 'octokit';
import {
  approveCertificatePreview, cosignCertificate, openSignatureSettings, openStudioCertificate, previewCertificate, revokeCertificate, updateSavedSignature,
} from '@/lib/studio-certificates';
import { certificateDigest, certificateSigningKey, signApproval, verifyCertificateChain } from '@/lib/certificate-signatures';
import { certificatePath, savedSignaturePath } from '@/lib/certificate-store';
import { gitBlobSha } from '@/lib/github-media';
import { GET as verify } from '@/app/certificates/[id]/route';
import { GET as keys } from '@/app/certificates/keys/route';
import catalog from '../public/studio-articles.json';

jest.mock('@clerk/nextjs/server', () => ({ auth: jest.fn(), clerkClient: jest.fn() }));
jest.mock('octokit', () => ({ Octokit: jest.fn() }));
jest.mock('../.source/article-versions.json', () => ({}));
jest.mock('../public/studio-articles.json', () => Array.from({ length: 5 }, (_, i) => ({
  path: `articles/article-${i}.md`,
  data: { title: `Private evidence ${i}`, review_status: 'published', authors: ['user_recipient'], bodyWordCount: 150,
    editorial_division: ['Medicine'], editorial_section: ['Medicine / Cardiology'] },
})));

function keyPair(kid: string) {
  const pair = generateKeyPairSync('ec', { namedCurve: 'prime256v1' });
  return { publicKey: { ...pair.publicKey.export({ format: 'jwk' }), kid },
    privateKey: { ...pair.privateKey.export({ format: 'jwk' }), kid } };
}

const firstKey = keyPair('first');
const secondKey = keyPair('second');
const identity = new AsyncLocalStorage<string>();
const as = <T>(id: string, run: () => Promise<T>) => identity.run(`user_${id}`, run);
const clerkUser = (id: string, roles: string[]) => ({ id: `user_${id}`, fullName: `<${id}>`, emailAddresses: [],
  publicMetadata: { roles, editorialDivisions: ['Medicine'], editorialSections: ['Medicine / Cardiology'] } });
const selection = { recipientId: 'user_recipient', request: { type: 'author_overall', tier: 'bronze' } };
const getRef = jest.fn();
const updateRef = jest.fn();
const getUser = jest.fn();
let accounts: Record<string, ReturnType<typeof clerkUser>>;
let head: string;
const states = new Map<string, Map<string, string>>();
const parents = new Map<string, string>();
const seen = new Set<string>();
let nextId = 0;
let updates: number;
const initialEnv = { ...process.env };
const originalCatalog = JSON.stringify(catalog);
const handwriting = [[[24, 65], [45, 50], [85, 92]]];
const replacement = [[[14, 30], [40, 95], [140, 80]]];

function visit(id: string, download = false) {
  return verify(new Request(`https://example.invalid/certificates/${id}${download ? '?download=1' : ''}`),
    { params: Promise.resolve({ id }) });
}

async function start(signer = 'chief') {
  const preview = await as(signer, () => previewCertificate(selection));
  const submit = () => as(signer, () => approveCertificatePreview(preview.id, selection, preview.token, preview.ranks[0]));
  return { id: preview.id, submit };
}

beforeEach(() => {
  process.env = { ...initialEnv, NEXT_PUBLIC_CLERK_ENABLED: 'true', THAIOML_EDITORIAL_REPOSITORY: 'test/private',
    THAIOML_BOT_GITHUB_TOKEN: 'test-token', THAIOML_CERTIFICATE_SIGNING_KEY: JSON.stringify(firstKey.privateKey),
    THAIOML_CERTIFICATE_PUBLIC_KEYS: JSON.stringify({ keys: [firstKey.publicKey] }) };
  accounts = Object.fromEntries([
    clerkUser('chief', ['editor_in_chief']), clerkUser('division', ['division_editor']), clerkUser('other', ['division_editor']),
    clerkUser('recipient', []), clerkUser('executive', ['chief_executive']), clerkUser('admin', ['admin']),
  ].map(account => [account.id, account]));
  head = 'root';
  states.clear();
  states.set(head, new Map(['chief', 'division', 'other', 'executive'].map(name => {
    const userId = `user_${name}`;
    return [savedSignaturePath(userId), JSON.stringify({ version: 1, userId, strokes: handwriting })];
  })));
  parents.clear();
  seen.clear();
  updates = 0;
  nextId = 0;
  getUser.mockReset().mockImplementation(async id => {
    if (!accounts[id]) throw { status: 404 };
    return accounts[id];
  });
  jest.mocked(auth).mockImplementation(async () => ({ userId: identity.getStore() } as Awaited<ReturnType<typeof auth>>));
  jest.mocked(clerkClient).mockResolvedValue({ users: { getUser } } as unknown as Awaited<ReturnType<typeof clerkClient>>);
  getRef.mockReset().mockImplementation(async () => ({ data: { object: { sha: head } } }));
  updateRef.mockReset().mockImplementation(async ({ sha }) => {
    if (parents.get(sha) !== head) throw { status: 409 };
    head = sha;
    updates++;
    return { data: { object: { sha } } };
  });
  jest.mocked(Octokit).mockImplementation(() => ({ rest: {
    repos: {
      get: async () => ({ data: { private: true, visibility: 'private' } }),
      getContent: async ({ path, ref }: { path: string; ref: string }) => {
        const content = states.get(ref)?.get(path);
        if (!content) throw { status: 404 };
        return { data: { type: 'file', encoding: 'base64', content: Buffer.from(content).toString('base64'), sha: gitBlobSha(Buffer.from(content)) } };
      },
    },
    git: {
      getRef, updateRef,
      getCommit: async ({ commit_sha }: { commit_sha: string }) => ({ data: { tree: { sha: commit_sha } } }),
      createTree: async ({ base_tree, tree }: { base_tree: string; tree: { path: string; content: string; sha?: null }[] }) => {
        const sha = `tree-${++nextId}`;
        const state = new Map(states.get(base_tree));
        for (const item of tree) {
          seen.add(item.path);
          if (item.sha === null) state.delete(item.path);
          else state.set(item.path, item.content);
        }
        states.set(sha, state);
        return { data: { sha } };
      },
      createCommit: async ({ tree, parents: [parent] }: { tree: string; parents: string[] }) => {
        const sha = `commit-${++nextId}`;
        states.set(sha, states.get(tree)!);
        parents.set(sha, parent);
        return { data: { sha } };
      },
    },
  } } as unknown as Octokit));
});

afterEach(() => {
  process.env = { ...initialEnv };
  catalog.splice(0, catalog.length, ...JSON.parse(originalCatalog));
});

test('requires Studio authority and keeps pending approvals private', async () => {
  const { id, submit } = await start();
  await expect(previewCertificate(selection)).rejects.toMatchObject({ httpStatus: 401 });
  await expect(as('admin', () => previewCertificate(selection))).rejects.toMatchObject({ httpStatus: 403 });
  await submit();
  expect(await as('executive', () => openStudioCertificate(id))).toBeNull();
  expect(await as('division', () => openStudioCertificate(id))).toMatchObject({ ranks: ['division_editor'] });
  const pending = await visit(id);
  const missing = await visit('00000000-0000-4000-8000-000000000001');
  expect(pending.status).toBe(404);
  expect(await pending.text()).toBe(await missing.text());
  expect(await (await visit(id, true)).json()).toEqual({ status: 'Certificate not found' });
  expect(getRef).toHaveBeenCalledTimes(6);
});

test('reuses responses after concurrent and interrupted approvals and writes one record', async () => {
  const { id, submit } = await start();
  expect(await Promise.all([submit(), submit()])).toEqual([id, id]);
  expect(updates).toBe(1);
  const sign = () => as('division', () => cosignCertificate(id, 'division_editor'));
  expect(await Promise.all([sign(), sign()])).toEqual([id, id]);
  expect(updates).toBe(2);
  expect(seen).toEqual(new Set([`certificates/${id}.json`]));
  expect(await (await visit(id, true)).json()).toMatchObject({ status: 'Verified' });
});

test('allows only one of two concurrently eligible cosigners', async () => {
  const { id, submit } = await start();
  await submit();
  const results = await Promise.allSettled(['division', 'other'].map(signer =>
    as(signer, () => cosignCertificate(id, 'division_editor'))));
  expect(results.map(item => item.status).sort()).toEqual(['fulfilled', 'rejected']);
  expect(updates).toBe(2);
});

test.each(['signer role', 'signer scope', 'recipient credit', 'removed article', 'reduced body length', 'editorial weight'])('requires a fresh request when %s changes', async change => {
  if (change === 'editorial weight') Object.assign(catalog[0].data, { authorContributionWeight: 2 });
  const { id, submit } = await start('division');
  await submit();
  if (change === 'signer role') accounts.user_division.publicMetadata.roles = ['author'];
  if (change === 'signer scope') accounts.user_division.publicMetadata.editorialDivisions = ['Pediatrics'];
  if (change === 'recipient credit') catalog[0].data.authors = ['user_other'];
  if (change === 'removed article') catalog.pop();
  if (change === 'reduced body length') Object.assign(catalog[0].data, { bodyWordCount: 149 });
  if (change === 'editorial weight') Object.assign(catalog[0].data, { authorContributionWeight: 1 });
  await expect(as('chief', () => cosignCertificate(id, 'editor_in_chief'))).rejects.toMatchObject({ httpStatus: 409 });
  expect((await visit(id)).status).toBe(404);
});

test('does not add newly credited articles to the frozen evidence', async () => {
  const { id, submit } = await start('division');
  await submit();
  catalog.push({ ...catalog[0], path: 'articles/new.md' });
  await as('chief', () => cosignCertificate(id, 'editor_in_chief'));
  expect(await as('chief', () => openStudioCertificate(id))).toMatchObject({ evidence: expect.any(Array) });
  expect((await as('chief', () => openStudioCertificate(id)))?.evidence).toHaveLength(5);
});

test('verifies anonymously across key rotation, escapes HTML, and preserves signatures after revocation', async () => {
  const { id, submit } = await start('division');
  await submit();
  process.env.THAIOML_CERTIFICATE_SIGNING_KEY = JSON.stringify(secondKey.privateKey);
  process.env.THAIOML_CERTIFICATE_PUBLIC_KEYS = JSON.stringify({ keys: [firstKey.publicKey, secondKey.publicKey] });
  await as('chief', () => cosignCertificate(id, 'editor_in_chief'));
  const publicKeys = await keys().json();
  expect(publicKeys.keys).toEqual([firstKey.publicKey, secondKey.publicKey]);
  const response = await visit(id);
  expect(response.headers.get('x-robots-tag')).toContain('noindex');
  expect(response.headers.get('cache-control')).toContain('no-store');
  const body = await response.text();
  expect(body).toContain('&lt;recipient&gt;');
  expect(body).toContain('Author Award: Bronze');
  expect(body).toContain('<strong>5 significant article contributions</strong> across the library.');
  expect(body).toContain(`https://example.invalid/certificates/${id}`);
  expect(body).toContain('@media print');
  expect(body).not.toMatch(/Private evidence|user_recipient|user_division|user_chief/);
  const certificate = await (await visit(id, true)).json();
  expect(Object.keys(certificate).sort()).toEqual(['approvals', 'award', 'id', 'issuedAt', 'signers', 'status']);
  expect(certificate.status).toBe('Verified');
  const approvals = await verifyCertificateChain(certificate.approvals);
  expect(approvals[0].issuedAt).toBeNull();
  expect(approvals[1].issuedAt).toBe(certificate.issuedAt);
  await expect(verifyCertificateChain(certificate.approvals.slice().reverse())).rejects.toThrow();
  const [header, payload, signature] = certificate.approvals[1].split('.');
  const claims = JSON.parse(Buffer.from(payload, 'base64url').toString());
  claims.award.recipient = 'Altered recipient';
  const tampered = `${header}.${Buffer.from(JSON.stringify(claims)).toString('base64url')}.${signature}`;
  await expect(verifyCertificateChain([certificate.approvals[0], tampered])).rejects.toThrow();
  await expect(as('division', () => revokeCertificate(id))).rejects.toMatchObject({ httpStatus: 403 });
  await as('chief', () => revokeCertificate(id));
  await as('chief', () => revokeCertificate(id));
  expect(updates).toBe(3);
  expect(await (await visit(id, true)).json()).toEqual({ ...certificate, status: 'Revoked' });
});

test('prints the frozen section total and emphasizes the section name', async () => {
  const input = {
    recipientId: 'user_recipient',
    request: { type: 'author_section', tier: 'bronze', scope: 'Medicine / Cardiology' },
  };
  const short = structuredClone(catalog[0]);
  short.path = 'articles/short.md';
  short.data.bodyWordCount = 110;
  const other = structuredClone(catalog[0]);
  other.path = 'articles/other-section.md';
  Object.assign(other.data, { editorial_section: ['Medicine / Gastroenterology'] });
  catalog.push(short, other);
  const preview = await as('chief', () => previewCertificate(input));
  await as('chief', () => approveCertificatePreview(preview.id, input, preview.token, 'editor_in_chief'));
  await as('division', () => cosignCertificate(preview.id, 'division_editor'));
  catalog.splice(0);
  const response = await visit(preview.id);
  expect(response.status).toBe(200);
  expect(await response.text()).toContain(
    '<strong>5.5 significant article contributions</strong><br>in the <strong>Cardiology</strong> section of the Medicine Division.',
  );
});

test('fails closed when the signing key is untrusted or Git is unavailable', async () => {
  const { id, submit } = await start();
  process.env.THAIOML_CERTIFICATE_SIGNING_KEY = JSON.stringify(secondKey.privateKey);
  await expect(submit()).rejects.toMatchObject({ httpStatus: 503 });
  expect(updates).toBe(0);
  getRef.mockRejectedValue(new Error('Git unavailable'));
  const response = await visit(id);
  expect(response.status).toBe(503);
  expect(await response.text()).toContain('Verification unavailable');
});

test('only the Chief Executive can issue or revoke Editor-in-Chief appreciation', async () => {
  const input = { recipientId: 'user_chief', request: { type: 'editor_in_chief' } };
  const preview = await as('executive', () => previewCertificate(input));
  await as('executive', () => approveCertificatePreview(preview.id, input, preview.token, 'chief_executive'));
  const body = await (await visit(preview.id)).text();
  expect(body).toContain('Certificate of<br>appreciation');
  expect(body).toMatch(/gratefully acknowledges<br>\s*your significant editorial contributions across the library\./);
  await expect(as('chief', () => revokeCertificate(preview.id))).rejects.toMatchObject({ httpStatus: 403 });
  await as('executive', () => revokeCertificate(preview.id));
  expect(await (await visit(preview.id, true)).json()).toMatchObject({ status: 'Revoked', approvals: [expect.any(String)] });
});

test.each([
  [{ type: 'division_editor', scope: 'Medicine' }, 'chief', 'editor_in_chief',
    'Division Editor of Medicine', 'to the Medicine Division.'],
  [{ type: 'section_editor', scope: 'Medicine / Cardiology' }, 'division', 'division_editor',
    'Section Editor of Cardiology', 'to the Cardiology section.'],
] as const)('prints the scope in the editorial appreciation title (%j)', async (request, account, rank, title, detail) => {
  accounts.user_recipient = clerkUser('recipient', [request.type]);
  const input = { recipientId: 'user_recipient', request };
  const preview = await as(account, () => previewCertificate(input));
  await as(account, () => approveCertificatePreview(preview.id, input, preview.token, rank));
  if (request.type === 'section_editor') await as('chief', () => cosignCertificate(preview.id, 'editor_in_chief'));
  const response = await visit(preview.id);
  expect(response.status).toBe(200);
  const body = await response.text();
  expect(body).toMatch(new RegExp(`</h1>\\s*<p class="award">${title}</p>`));
  expect(body).toContain('Certificate of<br>appreciation');
  expect(body).toContain(`your significant editorial contributions ${detail}`);
});


test('saves and removes a private signature for the current authorized account only', async () => {
  await expect(openSignatureSettings()).rejects.toMatchObject({ httpStatus: 401 });
  await expect(as('admin', () => updateSavedSignature(handwriting, null))).rejects.toMatchObject({ httpStatus: 403 });
  await expect(as('chief', () => updateSavedSignature([[[0, 0], [999, 5]]], null))).rejects.toThrow('Draw a signature');
  const initial = await as('chief', openSignatureSettings);
  await expect(as('chief', () => updateSavedSignature(replacement, null))).rejects.toMatchObject({ httpStatus: 409 });
  await as('chief', () => updateSavedSignature(replacement, initial!.revision));
  await as('chief', () => updateSavedSignature(replacement, initial!.revision));
  expect(updates).toBe(1);
  const updated = await as('chief', openSignatureSettings);
  expect(updated?.signature).toEqual(replacement);
  expect((await as('division', openSignatureSettings))?.signature).toEqual(handwriting);
  await as('chief', () => updateSavedSignature(null, updated!.revision));
  expect(await as('chief', openSignatureSettings)).toBeNull();
  await as('chief', () => updateSavedSignature(handwriting, null));
  expect((await as('chief', openSignatureSettings))?.signature).toEqual(handwriting);
});

test('requires a saved signature and freezes the version used for each approval', async () => {
  const { id, submit } = await start();
  const { revision } = (await as('chief', openSignatureSettings))!;
  await as('chief', () => updateSavedSignature(null, revision));
  await expect(submit()).rejects.toThrow('Save your handwritten signature');
  await as('chief', () => updateSavedSignature(handwriting, null));
  await submit();
  expect(await (await visit(id)).text()).not.toContain('M24 65 L45 50 L85 92');
  const saved = (await as('chief', openSignatureSettings))!;
  await as('chief', () => updateSavedSignature(replacement, saved.revision));
  await as('division', () => cosignCertificate(id, 'division_editor'));
  const page = await (await visit(id)).text();
  expect(page).toContain('<article class="certificate bronze">');
  expect(page).toContain('Author Award: Bronze');
  expect(page).toContain('M24 65 L45 50 L85 92');
  expect(page).not.toContain('M14 30 L40 95 L140 80');
  const signed = await (await visit(id, true)).json();
  expect(signed).not.toHaveProperty('handwritten');
  expect(signed.signers[0]).not.toHaveProperty('handwritten');
  const chain = await verifyCertificateChain(signed.approvals);
  expect(chain[0].handwrittenSignatureHash).toBe(certificateDigest(handwriting));
  const path = certificatePath(id);
  const record = JSON.parse(states.get(head)!.get(path)!);
  record.approvals[0].handwritten = replacement;
  states.get(head)!.set(path, JSON.stringify(record));
  expect((await visit(id)).status).toBe(503);
});


test('continues verifying previously issued certificates without handwritten signatures', async () => {
  const input = { recipientId: 'user_chief', request: { type: 'editor_in_chief' } };
  const preview = await as('executive', () => previewCertificate(input));
  await as('executive', () => approveCertificatePreview(preview.id, input, preview.token, 'chief_executive'));
  const path = certificatePath(preview.id);
  const record = JSON.parse(states.get(head)!.get(path)!);
  const [approval] = await verifyCertificateChain([record.approvals[0].jws]);
  delete approval.handwrittenSignatureHash;
  delete record.approvals[0].handwritten;
  record.approvals[0].jws = await signApproval(approval, await certificateSigningKey());
  states.get(head)!.set(path, JSON.stringify(record));
  const response = await visit(preview.id);
  expect(response.status).toBe(200);
  expect(await response.text()).not.toContain('<svg class="handwritten"');
});

test('renders the approved image after the issuer replaces their saved signature', async () => {
  const image = { png: 'iVBORw0KGgoAAAANSUhEUgAAAAIAAAABCAYAAAD0In+KAAAADklEQVR4nGNgYGD4DwIADvoE/EWwHYsAAAAASUVORK5CYII=' };
  const initial = (await as('chief', openSignatureSettings))!;
  const svg = Buffer.from('<svg xmlns="http://www.w3.org/2000/svg"><text>Signature</text></svg>').toString('base64');
  await expect(as('chief', () => updateSavedSignature({ png: svg }, initial.revision)))
    .rejects.toThrow('crop a valid signature image');
  await as('chief', () => updateSavedSignature(image, initial.revision));
  const saved = (await as('chief', openSignatureSettings))!;
  expect(saved.signature).toEqual(image);
  const { id, submit } = await start();
  await submit();
  expect((await visit(id)).status).toBe(404);
  await as('chief', () => updateSavedSignature(replacement, saved.revision));
  await as('division', () => cosignCertificate(id, 'division_editor'));

  const response = await visit(id);
  expect(response.status).toBe(200);
  expect(response.headers.get('Content-Security-Policy')).toContain("img-src 'self' data:");
  expect(await response.text()).toContain(`<img class="handwritten" src="data:image/png;base64,${image.png}" alt="">`);
  const signed = await (await visit(id, true)).json();
  expect(JSON.stringify(signed)).not.toContain(image.png);
  const [approval] = await verifyCertificateChain(signed.approvals);
  expect(approval.handwrittenSignatureHash).toBe(certificateDigest(image));
});


test('honors editorial judgments over word defaults and freezes them for issuance', async () => {
  Object.assign(catalog[0].data, { bodyWordCount: 100 });
  Object.assign(catalog[1].data, { bodyWordCount: 149 });
  Object.assign(catalog[2].data, { bodyWordCount: 92, authorContributionWeight: 3 });
  Object.assign(catalog[4].data, { bodyWordCount: 900, authorContributionWeight: 0 });
  const { id, submit } = await start();
  await submit();
  Object.assign(catalog[0].data, { bodyWordCount: 300 });
  await as('division', () => cosignCertificate(id, 'division_editor'));
  const issued = await as('chief', () => openStudioCertificate(id));
  expect(issued?.evidence.map(article => article.credit)).toEqual([0.5, 0.5, 3, 1]);
  expect(await (await visit(id, true)).json()).toMatchObject({ status: 'Verified' });
});
