import { source } from '@/lib/source';

const CACHE_SECONDS = 3600;
const ARTICLE_LIMIT = 2;

type TrendingArticle = { url: string; title: string };
let cached: { articles: TrendingArticle[]; expiresAt: number } | undefined;

export const dynamic = 'force-dynamic';

function rankArticles(rows: unknown[]): TrendingArticle[] {
  const pages = new Map(source.getPages()
    .filter(page => page.url.startsWith('/articles/'))
    .map(page => [page.url.replace(/\/+$/, ''), { url: page.url, title: page.data.title }]));
  const counts = new Map<string, [number, number]>();

  for (const row of rows) {
    if (!Array.isArray(row) || typeof row[0] !== 'string') continue;
    const path = row[0].replace(/\/+$/, '');
    if (!pages.has(path)) continue;
    const [, recent, previous] = row;
    if (!Number.isSafeInteger(recent) || recent < 0 || !Number.isSafeInteger(previous) || previous < 0) {
      throw new Error('Invalid pageview counts');
    }
    const [oldRecent, oldPrevious] = counts.get(path) ?? [0, 0];
    counts.set(path, [oldRecent + recent, oldPrevious + previous]);
  }

  const week = [...counts.values()].some(([recent]) => recent > 0) ? 0 : 1;
  return [...counts.entries()]
    .filter(([, views]) => views[week] > 0)
    .sort(([pathA, a], [pathB, b]) => b[week] - a[week] || pathA.localeCompare(pathB))
    .slice(0, ARTICLE_LIMIT)
    .map(([path]) => pages.get(path)!);
}

// Only log fixed categories. Provider messages can contain account and project identifiers.
function forbiddenReason(detail: unknown, key: string) {
  if (key.startsWith('phc_')) return 'public ingestion key cannot query events';
  if (typeof detail !== 'string') return 'upstream refusal';
  if (detail.includes('query:read')) return 'missing query:read scope';
  if (/required scope|insufficient scope/i.test(detail)) return 'insufficient API key scopes';
  if (/does not allow using personal API keys/i.test(detail)) return 'personal API keys disabled';
  if (/requested project|current project/i.test(detail)) return 'API key project mismatch';
  if (/requested organization/i.test(detail)) return 'API key organization mismatch';
  if (/IP address|allowlist/i.test(detail)) return 'IP restriction';
  if (/access to|permission/i.test(detail)) return 'insufficient permissions';
  return 'unclassified refusal';
}

export async function GET() {
  const projectId = process.env.POSTHOG_PROJECT_ID;
  const apiKey = process.env.POSTHOG_PERSONAL_API_KEY;
  const articleHost = process.env.POSTHOG_ARTICLE_HOST;
  if (!projectId || !apiKey) {
    return Response.json([], { headers: { 'Cache-Control': 'no-store' } });
  }

  if (!cached || cached.expiresAt <= Date.now()) {
    try {
      if (!/^\d+$/.test(projectId) || (articleHost && !/^[a-z0-9.-]+$/i.test(articleHost))) {
        throw new Error('Invalid PostHog project or article host configuration');
      }
      const host = process.env.POSTHOG_QUERY_HOST || 'https://us.posthog.com';
      const url = new URL(`/api/projects/${projectId}/query/`, host);
      if (url.protocol !== 'https:') throw new Error('PostHog query host must use HTTPS');
      const response = await fetch(url, {
        method: 'POST',
        headers: { Authorization: `Bearer ${apiKey}`, 'Content-Type': 'application/json', 'User-Agent': 'ThaiOML Trending' },
        redirect: 'manual',
        cache: 'no-store',
        signal: AbortSignal.timeout(8000),
        body: JSON.stringify({
          query: {
            kind: 'HogQLQuery',
            query: `SELECT properties.$pathname AS path,
              countIf(timestamp >= now() - INTERVAL 7 DAY) AS recent_views,
              countIf(timestamp < now() - INTERVAL 7 DAY) AS previous_views
              FROM events
              WHERE event = '$pageview'
                AND timestamp >= now() - INTERVAL 14 DAY
                AND timestamp < now()
                AND startsWith(properties.$pathname, '/articles/')
                ${articleHost ? `AND properties.$host = '${articleHost}'` : ''}
              GROUP BY path
              ORDER BY recent_views DESC, previous_views DESC, path ASC
              LIMIT 10000`,
          },
          name: 'weekly_trending_articles',
        }),
      });
      if (response.status === 403) {
        const error = await response.json().catch(() => null);
        const reason = forbiddenReason(error?.detail, apiKey);
        throw new Error(`PostHog query returned HTTP 403 (${reason})`);
      }
      if (!response.ok) throw new Error(`PostHog query returned HTTP ${response.status}`);
      const data = await response.json();
      if (!Array.isArray(data.results)) throw new Error('Missing PostHog query results');
      cached = { articles: rankArticles(data.results), expiresAt: Date.now() + CACHE_SECONDS * 1000 };
    } catch (error) {
      console.error('Unable to refresh trending articles:', error instanceof Error ? error.message : 'Unknown error');
      return Response.json([], { status: 503, headers: { 'Cache-Control': 'no-store' } });
    }
  }

  return Response.json(cached.articles, {
    headers: { 'Cache-Control': `public, max-age=300, s-maxage=${CACHE_SECONDS}` },
  });
}
