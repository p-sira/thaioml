# Certificate operations

Studio checks Clerk's current `publicMetadata.roles`, `editorialDivisions`, and `editorialSections`. Assign `chief_executive` through trusted Clerk administration for certificate issuance and revocation. This role grants certificate access without article permissions. Existing Clerk editor roles and scopes authorize the other approvals. Use separate staging Clerk accounts and a private staging editorial repository for rollout tests.

## Provision and rotate keys

Use an organization-owned ES256 key pair (EC P-256). Set a unique, stable `kid` for each key. The Workflow reads the following from GitHub Actions and applies them to the candidate Worker version.

| Setting | GitHub Actions storage | Value |
| --- | --- | --- |
| `THAIOML_CERTIFICATE_SIGNING_KEY` | Secret | Private JWK containing only `kty`, `crv`, `kid`, `x`, `y`, and `d` |
| `THAIOML_CERTIFICATE_PUBLIC_KEYS` | Variable | JWKS object with a `keys` array of public JWKs containing only `kty`, `crv`, `kid`, `x`, and `y` |

Use a protected administration workstation or the organization’s key management process to create the pair. With Node.js, generate a pair using `generateKeyPairSync('ec', { namedCurve: 'prime256v1' })` from `node:crypto` and export both objects with `export({ format: 'jwk' })`. Add the same `kid` to both. Store the private JWK in the organization's secret manager and pass it directly to GitHub Actions Secrets. Keep it out of Git, log output, shared files and shell arguments.

For rotation, add the new public JWK while retaining every still-trusted historical public key. Deploy the expanded key set before switching the signing secret to the new private JWK. Dispatch the frontend workflow with `skip_if_unchanged` disabled for both configuration changes. Confirm that `/certificates/keys` publishes both key IDs and that an older certificate still verifies after each deployment. Retain historic public keys through rollback as well. Removing a public key prevents verification of every approval signed by that key. Signing is unavailable when the secret is absent or fails the matching-key check.

## Author contribution credit

Studio uses readable body word count to suggest 0 below 100 words, 0.5 at 100–149, and 1 at 150 or more. Published articles without an assessment use that same default. The publication action validates the editor’s assessment and writes it atomically with the published revision. The deployed article catalog exposes only the numerical weight from a valid assessment. An invalid stored assessment earns zero. Studio sums the weights for the selected overall or section award. The first approval freezes the per-article weights. Cosigning requires every frozen article to retain at least its original weight in the deployed catalog. Previously issued certificates retain their signed evidence.

## Verify rollout

Run `npm --prefix webapp run build:worker`. In staging, issue a two-signature certificate using separate eligible accounts. Open the pending link while signed out and while signed in with an unauthorized account. Confirm that the public route returns 404 before the cosignature, then open it anonymously after cosigning. Confirm the names, scope, issue date and Verified status. Open browser print preview and check that the complete certificate and verification URL fit and that the signed JSON controls are hidden. Save a PDF and check its URL opens the live status. Download the JSON and verify both signatures using the published key set. Revoke the certificate with an eligible account and confirm **Revoked** at the same URL and that the JWS values remain intact.

The private repository's `editorial` branch stores one record per random ID at `certificates/<id>.json`. Keep these records in Git. The record contains private Clerk IDs and frozen article evidence. Approval and revocation writes use the same non-forced branch updates and conflict recovery as Studio. The content deploy workflow only watches public article and media paths. Verification reads the live editorial head and returns **Verification unavailable** if the record cannot be read or validated.

## Handwritten signatures

Each issuer draws their signature or attaches and crops an image in **Studio → Certificates → Signature settings**. Studio crops images in the browser and saves the resulting PNG, up to 480 × 150 pixels. The private editorial repository stores either the vector drawing or the cropped PNG at `certificate-signatures/<account-digest>.json`. Studio derives the path from the authenticated Clerk account. Replacing or removing the saved signature only affects future approvals. Previous saved values remain in private Git history.

Each approval snapshots the signature from its pinned Git parent and signs the snapshot digest as `handwrittenSignatureHash`. The verification page validates the snapshot and renders it for the issued certificate and print layout. The JSON download includes the signed digest. Issuance records created before handwritten signatures were added continue to verify. Keep both the profile signatures and pending certificate snapshots private.

## Verify signed JSON independently

Each entry in `approvals` is a compact JWS, ordered by approval time. Resolve the protected header’s `kid` against the trusted key set from `/certificates/keys` on the issuing host. Require `alg: ES256`, `typ: thaioml-certificate+jws`, and payload `version: 1`. The payload includes the certificate ID, award, signer name and rank, approval time and issue time. The final approval carries the issue time and, when cosigned, includes a `previous` value equal to the base64url SHA-256 digest of the UTF-8 JSON string encoding of the first compact JWS. A salted commitment binds private record data and the approving account. Verify the signed claims from the JWS payload. Check the live verification page for revocation because downloaded signatures establish issuance and the current revocation status comes from Git.

See [Cloudflare Workers Web Crypto](https://developers.cloudflare.com/workers/runtime-apis/web-crypto/), [JWS](https://www.rfc-editor.org/rfc/rfc7515.html), and [ES256](https://www.rfc-editor.org/rfc/rfc7518.html#section-3.4).
