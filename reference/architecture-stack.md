# System Architecture and Infrastructure

ThaiOML uses a decoupled three-tier architecture. Git remains the source of truth for published content.

## Frontend and editorial studio

- `webapp/` uses Next.js 16, React 19, Fumadocs, and Tailwind CSS v4.
- Cloudflare Workers hosts the application through OpenNext with Node.js compatibility.
- Fumadocs compiles Markdown and MDX from `webapp/content/docs/`; documentation pages do not query PostgreSQL at runtime.
- ThaiOML Studio manages drafts and published articles through GitHub-backed server actions in the private content repository configured by `THAIOML_EDITORIAL_REPOSITORY`. Its `editorial` branch stores drafts in `editorial/` and published articles in `articles/`. Publication is one non-forced commit; Studio has no write access to the application repository.
- Next.js prerenders the public Studio dashboard shell. `webapp/worker.js` serves the generated HTML for document requests to `/studio` and serves the generated route tree and dashboard page segment for standard Next.js prefetches from the current deployment. Other Studio Flight requests and search Flight requests use OpenNext so Next.js can select the matching React Server Component payload. The browser applies the existing theme cookie before hydration and waits for Clerk before requesting articles. Server actions and article editors also use OpenNext.
- The Worker also serves the prerendered public search shell directly. `npm run build:worker` copies the build-time Fumadocs export to `/search-index.json` in the Cloudflare static assets. The browser downloads it on the first submitted query and runs searches locally. Requests for this asset bypass the Worker.
- The Worker authenticates `GET /api/studio/articles` with Clerk and shares the private, uncached handler with the Next.js development route. One GitHub query retrieves the current editorial tree SHA, manifest and relevant 20-entry shard. For an initial request, the Worker can stream a current dashboard snapshot from GitHub as a raw blob. Editors and administrators receive the full snapshot. Other Studio users receive the snapshot for their username and current assignment roles. Scoped editors receive a stream of the snapshots for their current Clerk divisions, sections, and individual assignment roles. The browser merges overlapping results. A missing or invalid snapshot uses the shard already fetched. Shard reads check the tree and shard SHAs and apply current Clerk roles and draft assignments. If the first shard is missing, stale or invalid, a same-origin 307 pins the tree so a separate authenticated request handles Markdown parsing. Live reads process up to 10 drafts at a time and retry the index at shard boundaries. A changed directory requires a reload. The browser reveals 10 matching cards at a time.
- Studio revalidates the browser cache through the same private article endpoint. An unchanged revision returns an empty response when the cached data is usable. A dashboard with pages still missing asks for the complete authorized snapshot during revalidation, including when a rebuild has just made it available. When a snapshot is unavailable and the current index has changed, Studio reconciles saved browsing and search shards against their Git blob hashes if access is unchanged, then requests missing pages. The validation query skips the first shard for these requests and reads a shard separately if a fallback needs it. Snapshot rebuilds add shard information to support this reuse after a complete dashboard load. Older snapshots remain readable, and the existing workflow adds the shard information when it next runs.
- Deployment configuration lives in `webapp/wrangler.jsonc` and `webapp/open-next.config.ts`. Run `npm run build:worker` in `webapp/` before bundling with Wrangler. The entry point imports the generated Studio and search HTML as text and the two Studio Flight segments as binary modules from `.next/server/app/`. To check the Free plan budget, inspect CPU time in Cloudflare invocation logs separately for shell, prefetch, and article requests, including initial loads and index misses.
- Production frontend deployments run one at a time. Each build has a unique Next.js deployment ID, and the OpenNext deploy command maintains a mapping to recent Cloudflare Worker versions (up to 20 versions and seven days by default). Set the GitHub Actions repository variable `CF_PREVIEW_DOMAIN` to the account's `workers.dev` subdomain without the suffix. The existing deployment API token must also have Workers Scripts read access. Keep version preview URLs enabled and include secrets in the deployment itself rather than creating a separate secret-only version afterward.
- Cloudflare Static Assets serves current and retained files under `/_next/static/chunks/*` and `/_next/static/media/*` directly with one-year immutable caching. The frontend workflow keeps snapshots of up to 20 successful builds from the last seven days in a dedicated Actions cache. It merges identical paths with identical bytes and stops deployment if a path has conflicting bytes. It saves the history after deployment succeeds.
- The remaining `/_next/static/*` paths run Worker-first. This lets OpenNext route requests for manifests whose paths can recur across deployments. A static asset miss also reaches the Worker, which can use OpenNext to fetch an older build's asset when the request includes its deployment ID. The Studio shell includes the Next.js deployment response header so stale client navigation can reload.
- When the latest full upload differs from the Worker version serving production, the frontend workflow uses the live version's `CF_DEPLOYMENT_MAPPING`. It resolves the live build's `current` entry to the live Worker version ID, adds the candidate as `current`, and checks the uploaded mapping before promotion. To verify an old asset miss and an old manifest on a staged version, add it to the deployment at 0% and send requests to the custom domain with the candidate selected by the `Cloudflare-Workers-Version-Overrides` header.
- Managed figure bytes are stored in `media/editorial/{slug}/{image-id}` in the private content repository. Publication atomically copies referenced figures into `media/articles/{slug}/{image-id}` with the approved article. The build imports only verified raster assets into `webapp/public/media/`.

## AI, search, and terminology backend

- `backend/` uses FastAPI on Python 3.13 and is managed with `uv`.
- Google Cloud Run hosts the containerized service and may scale it to zero.
- The backend provides SNOMED CT lookup and automatic terminology linking. Ask the Library and its RAG endpoints are paused.
- All article-based AI input passes through the text-only media filter in `backend.services.ai_text`. RAG ingests published Markdown without image embeds, alt text, captions or media paths; Auto Link uses the same filtered text and returns the original body unchanged. Unsupported media syntax fails closed. The vector retriever requires the current AI text-policy marker, excluding legacy unfiltered records. Reconcile and reindex the full verified publication snapshot before restoring Ask the Library; never read or fetch figure bytes for AI ingestion.
- Protected routes verify Clerk JWTs before applying role dependencies.
- The public content build and publishing workflow must remain functional when this service is unavailable.

## Data tier

- Supabase PostgreSQL stores terminology and vector data.
- `pgvector` supports embedding search; `pg_trgm` supports fuzzy terminology lookup.
- The backend connects through SQLAlchemy and psycopg using `DATABASE_URL`.
- Production connections use the configured Supabase pooler and TLS. Do not encode a region, hostname, credential, or local fallback in application code.
- SNOMED tables are accessed through FastAPI and trusted database ingestion connections. Keep RLS enabled, revoke table privileges from `PUBLIC`, `anon`, and `authenticated`, and retain restrictive deny policies for the two API roles. Clerk authorization remains in FastAPI; browser clients do not query these tables directly.
- Primary keys supply the SNOMED ID indexes. Do not add duplicate indexes on `snomed_concepts.concept_id` or `snomed_descriptions.id`.
- SNOMED ingestion validates a complete International RF2 Snapshot locally, then atomically replaces active terminology with COPY into the existing tables. Release refreshes preserve RLS and indexes, remove retired records, and reject a replacement whose projected total database size reaches 460,000,000 bytes. The upload requires a maintenance window and temporary disk headroom for rollback.

## Supporting services

- Clerk is the authority for identities, sessions, and roles.
- PostHog provides client and server telemetry.
- The private content repository stores articles and editorial data; the public application repository stores code, governance, and trusted build workflows.
- OpenRouter and Hugging Face provide model and embedding services where configured.

## Configuration contract

Keep environment-specific values in environment variables or deployment secrets. Common variables include:

| Variable | Consumer | Purpose |
| --- | --- | --- |
| `NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY` | Webapp | Public Clerk configuration |
| `CLERK_SECRET_KEY` | Webapp server | Clerk server operations |
| `THAIOML_BOT_GITHUB_TOKEN` | Webapp server | Content repository only: Contents read/write, no application repository access or workflow permissions |
| `THAIOML_EDITORIAL_REPOSITORY` | Webapp server | Private editorial repository (`owner/name`); production supplied through the GitHub Actions repository variable of the same name |
| `THAIOML_CONTENT_READ_TOKEN` | Application repository Actions secret | Fine-grained read-only token for the private content repository (Contents read) |
| `THAIOML_DEPLOY_TOKEN` | Private content repository Actions secret | Separate fine-grained token for the application repository only (Actions read/write), used to dispatch the frontend deployment |
| `THAIOML_CONTENT_REPOSITORY_DIR` | Build environment | Local pinned Git repository containing the full content history |
| `BACKEND_URL` | Webapp server | FastAPI base URL for SNOMED suggestions and auto-linking. The frontend deployment passes the GitHub Actions repository variable of the same name to the Worker. |
| `NEXT_PUBLIC_API_URL` | Webapp server | Legacy fallback for local or older configurations without `BACKEND_URL`. |
| `DATABASE_URL` | Backend | PostgreSQL connection string |
| `OPENROUTER_API_KEY_RAG` | Backend | RAG generation provider |
| `HUGGINGFACE_API_KEY_EMBEDDING` | Backend | Embedding provider |
| `CLERK_JWT_ISSUER` | Backend | Clerk Frontend API HTTPS origin and JWT issuer |
| `CLERK_JWT_AUDIENCE` | Backend | Expected audience of the Clerk JWT template |

Before adding a variable, check existing settings and deployment configuration. Publicly prefixed values must never contain secrets.

### Git-backed media

Studio reuses the existing GitHub bot credential and private editorial repository; no separate image service configuration is needed. Upload PNG, JPEG, WebP and GIF attachments up to 5 MiB, with at most 20 registered images per article. Browser URL imports require CORS permission; otherwise download and attach the image manually or preserve its source link. The server does not fetch arbitrary external URLs. Media is stored as supplied, without resizing, metadata stripping or full image decoding. Verify reuse rights and patient privacy, including file metadata, before uploading. SVG is excluded from uploads.

Article saves, review records, publication, draft removal, media registration and cleanup, and index updates use atomic non-forced Git data API commits. When GitHub definitively rejects a write because another writer advanced the branch, Studio retries up to three times with increasing randomized delays, provided the retry window has not exceeded 15 seconds. Each attempt reloads authorization, the current branch head and article revision and repeats workflow, media and index validation. Each publication attempt, including a new request from the same tab, checks both the saved draft revision and the published revision observed when the tab opened. A change to either revision stops the operation. Unconfirmed ref updates are never automatically replayed: Studio verifies whether the attempted commit is the branch tip or an ancestor. Writes carry a server-generated, authenticated operation receipt in the commit message, bound to the account, repository, operation, expected article revision, expected published revision for publications, and payload. A repeated identical request can recover a confirmed result from the latest 20 commits affecting that article if the saved revision is still current; otherwise the revision guard rejects stale changes. Conflict, retry, exhaustion and recovery events are recorded in server logs without article content or account identifiers. Git retains previous revisions. No separate queue or storage service is required.

### Git-backed Studio metadata index

The private `editorial` branch stores generated files at `index/manifest.json` and `index/000.json` onward. Each shard contains up to 20 draft summaries and any derived collection links. The manifest records the schema version, editorial directory tree SHA, draft count, shard blob SHAs, concept IDs, and a compact search filter per shard. Studio uses the concept IDs to select the shards for an exact SNOMED link lookup, then authorizes the matching draft before redirecting. Markdown remains authoritative. Do not hand-edit generated metadata or copy it to the public repository.

Studio stages draft additions, edits, media inventory changes and publication cleanup, along with bounded incremental index changes. It advances the editorial branch once using a non-forced ref update. Unchanged shards and draft summaries can be reused from the pinned parent. For draft removal or an index update exceeding four shards or ten parsed drafts, Studio records a compact delta in the same manifest and atomic commit whenever the parent tree has a verified index or delta. The delta binds the previous index to the new editorial tree SHA, lists removed paths and contains current summaries of new or modified drafts. Successive Studio changes extend it until the rebuild workflow replaces the index. Browsing and search use a matching delta to exclude superseded summaries and include the updated summaries, without reading the full Git trees. Every returned draft is authorized against current Clerk permissions. After an external push that has no matching delta, browsing uses the live fallback and search compares the indexed and current immutable Git trees; only drafts with matching paths and blob hashes can use prior summaries. Without a compatible prior index, search reads current drafts in bounded batches. Concept lookup still requires a current index. The public publication commit contains only the public article and its approved media.

The private rebuild workflow assembles `index/dashboard.json`, assignment snapshots under `index/assigned/`, and division and section snapshots under `index/scoped/` from verified shards. The manifest records their Git blob SHAs. Assignment snapshots include the summaries and collection memberships permitted for the specified Clerk user ID and role combination. Studio carries the snapshot pointers forward when the ordered shard hashes are identical, including after body-only edits that leave the indexed summaries and collection memberships intact. An incremental update with different shard hashes drops the snapshot pointers in the same commit. The Worker checks the current tree and snapshot blob SHA before streaming it. Until the workflow publishes current snapshots, Studio uses verified metadata shards. Search filters skip shards that cannot contain a query match and include collection hubs needed for folder membership. The browser verifies text matches. Older manifests remain readable with sequential shard search until rebuilt. Run the workflow once when enabling snapshots for an existing repository.

Bootstrap the index in a clean private editorial checkout before deploying the indexed write path. From the application checkout, run `npm --prefix webapp run rebuild:editorial-index -- /path/to/private-editorial-checkout`, then commit the generated index files in the private checkout. The generator reads drafts from the checked-out Git commit. Install [the rebuild workflow](examples/editorial-index-workflow.yml) in the private repository to validate Studio commits and regenerate the index after direct pushes and bulk imports. Its push is non-forced, so a newer editorial commit cannot be overwritten. During the interval before a direct push is indexed, dashboard requests use the live read path and may exceed the normal CPU budget.

Run the same offline rebuild when upgrading an index that lacks search filters, scoped snapshots, or concept IDs. Older current manifests remain readable, but Studio must scan metadata shards for a concept lookup. Concept navigation does not use stale manifests; it falls back to published articles or reports the temporary index unavailability.


## Isolated content deployment

The private editorial repository's [publication workflow](examples/published-content-deploy-workflow.yml) dispatches the trusted application deployment on pushes to `editorial` that change `articles/**` or `media/articles/**`. It uses a separate Actions credential and does not check out or execute content-repository code. The Studio bot retains its content-only access. The application workflow also checks for publication changes hourly as a fallback and supports manual deployment.

The application workflow fetches a pinned commit and its history into a bare repository with a read-only credential. It never checks out or runs content-repository code. The importer accepts only regular non-executable `articles/{slug}.md` files in the published state and referenced, hash-verified raster figures under `media/articles/{slug}/`. Other paths never enter the application build. Article metadata uses YAML only; articles compile in plain Markdown mode. Publication and contributor history are derived from the same pinned private commit. A cache marker records successful deployments; publication dispatches and scheduled runs skip builds when the code and publication history are unchanged. Manual dispatches build by default and can opt into this check. Scheduled GitHub Actions runs can be delayed.

To enable event-driven publication, set `THAIOML_DEPLOY_TOKEN` in the private content repository's Actions secrets. Select only the application repository when creating the fine-grained token, with Actions read/write permission. Deploy the updated application workflow first, then install the publication workflow in the private repository's `.github/workflows/published-content-deploy.yml`. Dispatch the private workflow manually to verify the connection.

### One-time cutover

1. Pause Studio edits and other content writers during the cutover. Revoke the Studio bot's application-repository access; retain Contents read/write access only to the private content repository, with no workflow write permissions.
2. Set `THAIOML_CONTENT_READ_TOKEN` in the application repository's Actions secrets. Use a separate fine-grained token with access only to the private content repository and Contents read permission. Retain the existing repository variable `THAIOML_EDITORIAL_REPOSITORY`.
3. Move existing draft files byte-for-byte into `editorial/`, any published files into `articles/`, and image files into the corresponding `media/` subdirectories; regenerate `index/` using the trusted application generator. Preserve the original Git history with an ordinary fast-forward commit. There are no compatibility paths after this migration.
4. Coordinate the private branch update and application deployment. Verify the new Studio URL, dashboard, publication, and public build before resuming edits. Install the updated [index rebuild workflow](examples/editorial-index-workflow.yml) in the private repository. Do not grant the Studio token workflow write access.
5. For local builds or RAG ingestion, fetch the private content repository at the desired full-history revision, set `THAIOML_CONTENT_REPOSITORY_DIR` to its absolute path, then run `npm --prefix webapp run import:published-content`. Use the imported `webapp/content/docs` directory as the RAG source.
