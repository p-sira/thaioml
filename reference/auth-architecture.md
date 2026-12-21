# Authentication and Authorization Architecture

Clerk is ThaiOML's authority for identity, sessions, and roles. The Next.js application handles browser sessions, while FastAPI verifies forwarded Clerk JWTs independently.

## Webapp authorization

- Server components, route handlers, and server actions use the asynchronous Clerk server APIs.
- Protected pages read `user.publicMetadata.roles` on the server. The static Studio shell uses browser Clerk state only for sign-in navigation and UI controls. For each dashboard batch, including live fallback requests, the StudioArticle Durable Object verifies the Clerk session against the request origin with `@clerk/backend` and fetches the current user. The Next.js route uses `currentUser()`. Both paths enforce the same server-side editorial role and assignment checks before returning draft data.
- Studio derives the dashboard revision from the private repository, draft tree, index manifest, and the current Clerk account, roles, and editorial scopes. It validates cache reuse and pagination only after authenticating the request and reading current permissions. A change in access invalidates all cached draft summaries and searches.
- Client-provided role or identity values are display or input data and cannot authorize an operation.
- Secrets and Clerk server clients remain outside client components.

### Studio editorial roles

- Set editor titles in Clerk public metadata using `editor_in_chief`, `division_editor`, or `section_editor` in the `roles` array. Set the division and section scopes with `editorialDivisions` and `editorialSections` arrays of labels. For example, `{"roles":["section_editor"],"editorialSections":["Medicine / Cardiology"]}` grants editorial access to articles with the explicit `editorial_section` label `Medicine / Cardiology`.
- Division and section editor access matches the corresponding explicit article labels case-insensitively. Scoped editors can also access their own author or reviewer assignments through those roles. Missing scope labels grant no article permissions. The editor-in-chief and administrators have access to all drafts. The legacy `editor` role keeps its existing permissions on accounts without a scoped editor role.
- Division editors, the editor-in-chief, administrators, and unrestricted legacy editors can use Studio's Manage Users page to grant the medical reviewer role to themselves or other accounts and the student reviewer role to themselves. They can also select a division and section to add its full path to another section editor's `editorialSections`. Section assignments preserve existing labels.
- The Clerk role `student_reviewer` authorizes independent student review of assigned articles; the role `reviewer` authorizes independent medical review by qualified professionals.
- The editor-in-chief, administrators, and unrestricted legacy editors can also grant the `author` role and grant the `student_reviewer` role to another account. The Studio role actions check the actor's current Clerk roles and merge changes into the target's public metadata. Editors verify eligibility before granting review roles. Account role grants are separate from article assignments and verified profile credentials.
- The Redirects page and its save action require the administrator or editor-in-chief role. The server verifies current Clerk roles before opening or changing the shared redirect registry.
- Review confirmation requires the corresponding Clerk role, the matching article assignment, independence from the credited authors, and the current saved content revision. A user can hold more than one role, but authors cannot independently review their article.
- Student reviewers must confirm their own reviews. An editor or administrator may record an explicit proxy confirmation from an assigned reviewer with the qualified reviewer role. Resolve that reviewer's identity and roles through Clerk on the server; the authenticated recorder and actual reviewer are distinct fields in the resulting record.
- The server computes the review revision fingerprint and records confirmations; current review credits and the medical review date are derived from valid records. Neither client-supplied roles, reviewer names, review history, review dates, nor status labels constitute authorization.
- Studio authorizes workflow actions and content writes against the saved stage, current Clerk roles, and saved article assignments and editorial scope. The proposer can edit pitch details. Only the active author can edit teaching content or manage images in Drafting. Reviewers must be assigned and independent to annotate an article in review or return it to Drafting. The active author can reply during review. Editors retain assignment and publication controls within their scope.
- Either independent review advances the saved revision to `approved`, displayed as **Ready for editorial check**. Editors may also approve a saved revision in review and can publish an approved revision or return it to Drafting. Administrative stage overrides apply to saved content with an active author assigned, including direct publication. Editorial actions confer no review credit.

## JWT forwarding

Calls from the webapp to protected FastAPI routes request the Clerk JWT template named `jwt-ask-library`:

```ts
const authState = await auth();
const token = await authState.getToken({ template: 'jwt-ask-library' });
```

The template supplies the role claims consumed by the backend, including `org_role` and `public_metadata.roles`. Set the template's static `aud` claim to the value of `CLERK_JWT_AUDIENCE` for that environment. Configure `CLERK_JWT_ISSUER` with the exact HTTPS Clerk Frontend API origin in the template's `iss` claim. The backend derives the JWKS endpoint from that origin.

For Cloud Run, set both values as GitHub Actions repository variables or secrets. A repository variable takes precedence if both exist. Add the audience in Clerk and confirm that a freshly issued template token contains the expected claims before deploying this verifier. Local development uses the same settings in the backend environment.

## Backend verification and roles

`backend/src/backend/core/auth.py`:

1. Reads the bearer token.
2. Resolves the signing key from the configured issuer’s JWKS endpoint.
3. Verifies the RS256 signature, issuer, audience, expiration, and subject.
4. Collects roles from `org_role`, `public_metadata.roles`, or the supported compatibility claims.
5. Returns `401` for invalid tokens, `403` when no allowed role matches, and `503` when verification is unavailable.

Use `require_role(...)` on protected routes. Do not decode tokens without signature verification, trust user-editable request data for roles, expose tokens in logs, or add a second identity authority.

## User references

- Persistent profile links, editorial assignments, completed credits, and review records use the exact, case-sensitive Clerk user ID. After checking profile visibility, `/user/{id}` temporarily redirects to `/user/{username}` when the account has an unambiguous URL-safe username. Accounts without one retain their ID URL. Username URLs resolve live through Clerk; ID-shaped usernames are reserved for persistent references. Users can change their usernames without changing those references.
- Studio looks up new contributors through Clerk and records display labels in article frontmatter for static rendering. The labels have no authorization role.
- Verified identities across Clerk development and production instances may be recorded in `webapp/src/lib/public-contributor-identity.ts`. Public profile routes resolve those IDs to the account in the configured Clerk instance, and the build aggregates their published credits once per article. The publishable key identifies the instance mode; without a recognized mode no mapping is applied. This preserves original Git attribution and review fingerprints. The mapping is explicit and case-sensitive; matching names or usernames never establishes equivalence. It must not be used for sessions, editorial assignments, roles, or authorization.

### Public profiles and verified credentials

- Profiles are private unless the build-time published contribution count for the exact current Clerk user ID (including verified historical public credits) is positive or Clerk private metadata contains `thaiomlProfilePublic: true`. Only the account owner can change voluntary visibility through a validated server action; the action rejects visibility changes for credited contributors. The server resolves the target user to check visibility and returns not found to unauthorized visitors before rendering any personal data or metadata. Private profiles use generic noindex metadata and do not offer sharing. Published contributor profiles remain public even if an editorial role is later removed; a role assignment alone does not make a profile public. The contribution pane and profile social-metadata contribution count are shown only for users with a current editorial role. Published article credits remain intact. Authorized editors can manage private accounts through Studio's Manage Users page.

- `/settings` uses ThaiOML navigation with Clerk’s composable profile sections. Profile puts Clerk’s photo, name, and username controls beside the ThaiOML public details form. Security uses Clerk’s built-in controls for sign-in methods, account recovery, and sessions, including Clerk’s verification and reverification flows. The composable UI package is pinned because its exports are experimental.
- Clerk private metadata stores `thaiomlProfile` (optional public bio, affiliations, links, and up to two public contact emails) and `thaiomlCredentials` (verified medical degree and board-certified specialties). The server exposes only validated profile fields and badge data; account emails and other metadata are never used as public contact details. Private metadata avoids adding profile data to JWT claims.
- Signed-in users may update only their own `thaiomlProfile` through the validated server action. Division editors, the editor-in-chief, administrators, and unrestricted legacy editors can set or revoke another user's medical credentials from Studio's Manage Users page or their public profile. Self-verification is blocked in the server action.
- Profiles show the highest editorial role in this order, editor-in-chief, division editor, section editor, legacy editor, medical reviewer, student reviewer, and author. The administrator badge is independent. Medical verification appears separately as Verified MD or Board-certified specialist, based on the saved credentials. A board-certified specialty requires a verified medical degree. Affiliations, bio and links are self-reported.

### Terms acceptance

- Clerk's required legal acceptance on signup remains the authority for native signup acceptance. Clerk stores a timestamp (`legalAcceptedAt`), without a document revision.
- The build computes a SHA-256 revision identifier over the English and Thai Terms of Use source documents in order. Both Terms pages display the same abbreviated revision. Changes to either document produce a new identifier; retain the exact source documents in Git and record the actual effective time of each production revision so Clerk's timestamp can be compared against the release history. Do not treat the current revision as the revision accepted by an existing account.
- Publish updates to the Terms and Privacy Policy and notify registered users of material changes. No routine reacceptance prompt is required. Obtain express acceptance or consent separately when legally required. A mandatory reacceptance flow would be a separate policy decision.

## Verification

Exercise missing, expired, malformed, insufficient-role, and permitted-role tokens. Confirm frontend redirects and API status codes without logging bearer tokens or complete JWT payloads.

## Certificate authority

ThaiOML Studio checks current Clerk roles and editorial scopes for certificate approvals and revocation. The certificate-specific `chief_executive` role grants access to Studio certificates. See the [certificate runbook](certificate-runbook.md) for the signing key and deployment contract.
