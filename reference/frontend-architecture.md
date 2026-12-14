# Frontend Architecture

ThaiOML's public library and interactive application share one Next.js application. Fumadocs compiles the content in `webapp/content/docs/`; there is no separate runtime documentation database or HTML proxy.

## Content routing

- `webapp/source.config.ts` defines the Fumadocs source.
- `webapp/src/lib/source.ts` loads that source at the root URL.
- `webapp/src/app/(docs)/[...slug]/page.tsx` renders content and generates static parameters.
- Explicit application routes such as `/chat`, `/studio`, `/settings`, and `/user/[userId]` coexist with the documentation catch-all. Legacy `/cms` and `/editorial` URLs redirect to `/studio` and its corresponding article routes.
- Studio article URLs use `/studio/editorial/{slug}` without a file extension. Legacy `.md` URLs permanently redirect to the extensionless route, preserving query parameters. Git file paths, editorial index entries, recent-article identifiers and server-side authorization continue to use `editorial/{slug}.md`.
- Public documentation also uses extensionless URLs. Markdown links and bookmarks ending in `.md` permanently redirect to the canonical route at the root or under `/guidelines`, `/articles`, and `/stub`, preserving query parameters.
- `/search/` runs Fumadocs keyword search in the browser against a build-time export of the published library. The homepage and search page share `LibrarySearchBox` and use the `q` URL parameter. After the first nonempty query loads the index, further searches on that page reuse it in memory. The index is rebuilt with each frontend deployment. A fresh page load revalidates it using Cloudflare's static asset ETag. Open search pages keep their loaded index until reloaded. The legacy `/api/search` endpoint still supports server-side queries.
- `/user/[userId]` resolves live Clerk identity and permissions on the server from a persistent ID or username. Authorized ID requests redirect temporarily to the current username when available. At build time, `source.config.ts` generates a public contribution count index and numbered JSON assets with ten article summaries per page, including the first page. Only published articles and completed public credits enter the index. The profile looks up the count by exact Clerk user ID without importing the compiled article catalog; the browser fetches the selected page directly from static assets. No contribution API, backend, GitHub request, or runtime Markdown scan is necessary. The article display size is shared with Studio, whose private draft requests continue to authorize each batch independently.
- The same build-time Git history walk generates publication versions and dates for the public article footer and the deployed publication information in Studio's individual editor. No publication-history query is made during page requests.
- Public articles reuse the compiled Fumadocs table of contents and heading IDs for responsive navigation and section links. The compact article metadata row provides sharing and printing, and its details popover provides citation copying and error reporting through the existing contact email. These actions use browser APIs; no backend service or new stored article fields are required. Printing includes collapsed teaching content and the full credits footer.
- The homepage and public articles expose Open Graph and large-image social card metadata using the canonical public library origin. The homepage uses a static branded PNG; each published article has a distinct 1200 × 630 branded PNG generated from its title and abstract before the Next.js build (or development server startup). Content-derived image filenames change when the title or abstract changes, and unchanged images are reused. Generated files are ignored by Git and deployed as public assets; no draft data, runtime image rendering, or backend request is required. Article descriptions fall back to the description field or title-based text, and publication dates are included when available.
- Public profiles share their stable Clerk-ID URL through the same native sharing and clipboard controls as articles. Server-rendered social metadata uses the canonical profile URL, validated public bio, display name, published contribution count, and existing public Clerk profile photo (or the branded site image if absent). The profile page and metadata share a request-scoped identity lookup; contact details, account emails, and private metadata are not included in the card. No additional profile image storage is required.
- Studio users search the drafts they can access. Editors and administrators can also search a static catalog of published article summaries. With a current snapshot, one authenticated response supplies all drafts the viewer can access. Published entries open the existing revision route, and drafts take precedence for the same filename. Active counts wait for the draft dataset. Folder and archive totals also wait for the published catalog when the viewer can use it.
- The editor-in-chief sees every draft in Active Articles. Division and section editors see drafts with matching explicit labels and work assigned to them through their author or reviewer roles. Scoped editors receive snapshots for their current Clerk labels and assignments when available. When a current snapshot is unavailable, keyword search skips irrelevant metadata shards using the Git-backed search filters. Browsing can still use the live fallback when the metadata index is being rebuilt.
- Studio stores authorized draft summaries, collection memberships, and cursors in tab-scoped session storage. On each dashboard load, including a return from the browser back-forward cache, an authenticated request validates the saved revision before Studio displays the summaries. When access is unchanged and a current index exists, Studio reuses verified shards and loads missing ones. It stores up to eight normalized search results separately from browsing progress. Searches use loaded summaries locally and ask the server to skip verified shards already downloaded. Draft bodies and the published catalog stay outside this cache.
- Studio records the last five distinct article paths opened in the editor in browser storage keyed by the Clerk account ID. The dashboard matches these paths against the articles currently visible to the account to display titles and links.
- Studio remembers the selected folder, article tab, status filter, search text, revealed card count and vertical scroll position in account-specific session storage. Returning to the dashboard restores the view within the same browser tab; article data still follows the authenticated cache validation and current permissions.
- Studio keeps unsaved Markdown, metadata and submitted comments in local browser storage by Clerk account and article. Opening an article with a browser copy shows a recovery dialog. Users can restore a copy based on the same Git blob or continue editing and reopen the dialog from **Browser drafts**. If the saved revision has changed, the dialog offers the browser copy as selectable Markdown for manual recovery. A confirmed GitHub save clears the current session’s backup.
- Studio computes article-body comparisons in the browser. The last saved baseline uses the loaded or most recently confirmed GitHub revision in the open editor without a network request. It loads published and reviewed baselines only when selected, caches them in the open article session, and reuses a published body already loaded for revision. The reviewed cache is tied to the latest saved review record. New reviews store the source Git commit; older review records use a bounded, date-based history lookup and verify the content fingerprint. Comparison fetches use the existing article authorization and return the body and title. Studio renders the title from frontmatter in both editors, the preview, and comparisons.
- `/contribute/` remains a static public introduction. Once Clerk loads, visitors with any editorial role are redirected to Studio, where the dashboard links to the public editorial guidelines. This navigation does not authorize draft access.
- HTML responses advertise `/speculation-rules.json` through the native `Speculation-Rules` header, including the Worker-served Studio and search shells. Only `/about/` is eligible for explicit prerendering; the role-dependent contribution page is excluded. Serve the rules asset as `application/speculationrules+json` in Next.js and Cloudflare.
- References and automatic SNOMED mappings are stored in terminal JSON containers in the article Markdown. Studio extracts these outside the rich-text editor, and the compiler removes their storage blocks before rendering. Dashboard shards contain only summary metadata and compact hub membership, not the containers.
- Contribution pages order articles by the most recent recorded review date for credited reviewers, or the latest public Git revision date for authors, editors and legacy reviews without a recorded date. Author and editor credits do not currently store individual contribution timestamps, so their ordering is approximate. Unknown dates sort last, with title and URL as deterministic tie-breakers. The deployment checkout retains Git history for this build-time calculation.
- Internal links use relative paths so builds work across local, staging, and production hosts.

Publishing content must not require the FastAPI backend or PostgreSQL at request time.

The article format contract lives in [content-format-specification.md](content-format-specification.md). Update it and its linked example whenever content schemas, serialization or rendering support changes.

## Theme resolution

The supported themes are `leuko`, `darkroom`, and `progressnote`. Resolve them in this order:

1. Read the `thaioml-theme` cookie during server rendering and before hydration.
2. Use the operating-system color preference when no cookie exists.
3. For an authenticated user, reconcile the cookie with Clerk `publicMetadata.theme`.
4. Persist an explicit setting to both Clerk metadata and the shared production cookie.

Keep the synchronous path available to anonymous users and avoid introducing a client-only flash. Do not create a competing local-storage preference.

## Styling

- Use the established CSS variables and theme palette.
- Tailwind's `dark:` utilities follow the selected `darkroom` theme via `data-md-color-scheme`, rather than the operating-system preference directly.
- Prefer flat surfaces, restrained borders, and readable typography; avoid glassmorphism.
- Preserve the 16px root geometry expected by Tailwind.
- Opacity modifiers can produce invalid `color-mix()` output when a Tailwind color aliases a complex external variable. Use a base color plus the `opacity-*` utility when that mapping is involved.
- Use semantic elements unless a demonstrated third-party style collision requires another accessible pattern.

## Verification

For routing or content-loader changes, run the relevant tests and a production webapp build. For theme changes, verify first paint, hydration, anonymous system preference, stored cookie preference, authenticated reconciliation, and a settings update.
