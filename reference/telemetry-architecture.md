# Telemetry Architecture

ThaiOML uses PostHog for client and server telemetry. Telemetry must not interrupt the primary workflow or expose sensitive medical content, credentials, tokens, or identifiable patient data.

## Client telemetry

- `webapp/src/lib/browserAnalytics.ts` downloads and initializes PostHog after the shared `cookie_consent` cookie is `granted`. The event filter checks the cookie again before every capture, including after cookie expiry or a change in another tab.
- The cookie banner and privacy settings update consent through the same helper.
- New client events must remain behind the same consent decision.
- The webapp uses `NEXT_PUBLIC_POSTHOG_PROJECT_TOKEN` (with the legacy `NEXT_PUBLIC_POSTHOG_KEY` as a fallback) and `NEXT_PUBLIC_POSTHOG_HOST` for ingestion. Pageviews include client-side route changes.
- Captured URLs omit the `q` search parameter and retain the pathname used for trending articles. Autocapture omits element text and attributes, and session recording is disabled.

## Trending articles

- `/api/trending` queries aggregate `$pageview` counts from PostHog for the latest rolling seven days and the immediately preceding seven days. Only URLs matching currently published `/articles/` pages are eligible. The API ranks articles with views in the latest week first, then fills any remaining slots with articles viewed in the preceding week.
- The Worker uses a separate Durable Object instance keyed by `/api/trending` for OpenNext and the in-memory ranking cache. The homepage reserves one line for article links while the request runs. Once the request settles, it shows ranked results and fills remaining slots with distinct recent publications. The row fits three links by default, four at 36rem of available width, and five at 48rem. Long titles truncate to stay on one line. An empty or failed response shows suggestions only.
- Configure `POSTHOG_PROJECT_ID` and `POSTHOG_PERSONAL_API_KEY` as server-only Cloudflare Worker secrets (or in `webapp/.env.local` for local development). Use a personal API key restricted to the same project as the browser SDK, with only `query:read` permission. The public `phc_` project token is write-only and produces HTTP 403 on the query endpoint. After updating the Worker secrets, verify that `/api/trending` returns HTTP 200. An empty array with HTTP 503 indicates an upstream or configuration error. `POSTHOG_QUERY_HOST` defaults to `https://us.posthog.com`; set it to the private API host for the project's region. Set `POSTHOG_ARTICLE_HOST` to the public site's hostname to exclude development and staging traffic.
- Aggregate results are cached for an hour per warm server instance, with public cache headers on successful responses. The API exposes only canonical article titles and URLs; it never returns event details or credentials. No new analytics events or database storage are required.

## Server telemetry

- `backend/src/backend/api/routes.py` initializes the Python PostHog client from `POSTHOG_API_KEY` and `POSTHOG_HOST`.
- The client is disabled when the API key is absent.
- The terminology proxy forwards `X-Analytics-Consent: granted` from the current browser consent cookie. FastAPI skips captures when consent is absent or denied.
- Authenticated events use the verified Clerk `sub` as `distinct_id`. Terminology events include counts and match type only.
- Server telemetry failures must not change the endpoint's functional result.

## Studio save timing

- The browser records a local User Timing entry named `studio.article.save` for each save, review, or publication attempt. It contains the total time from the save handler to completion and details for validation, the Server Action, and any follow-up confirmation. Inspect these entries in the browser with `performance.getEntriesByName('studio.article.save')`.
- Cloudflare invocation logs include `Studio article save timing` with the action outcome, total server time, time spent in each stage, and the count of branch-update retries. Stage times accumulate across attempts. The timing records contain no article paths, content, or account identifiers.

## Event taxonomy

Reuse an existing event when it represents the same user action. Current cross-service names include:

| Event | Producer |
| --- | --- |
| `title_check_performed` | SNOMED suggestion endpoint |
| `auto_link_used` | Automatic terminology linker |

Keep event meanings and property types stable. Prefer counts, booleans, identifiers, and coarse operational metadata over raw prompts, article text, search content, or clinical data.

## Verification

For client changes, test first visit, acceptance, refusal, and later revocation. For server changes, test configured and disabled clients plus success and failure paths. Confirm that event producers use the same name and compatible properties.

## Certificate links

Public certificate verification serves a standalone page without analytics scripts. Browser analytics drops events on certificate routes and events containing a certificate link, including sign-in return links and referrers.
