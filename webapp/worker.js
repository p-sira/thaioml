import { env } from 'cloudflare:workers';
import { createClerkClient } from '@clerk/backend';
import { studioArticles } from './src/lib/studio-articles';
import studioHtml from './.next/server/app/studio.html';
import searchHtml from './.next/server/app/search.html';
import openNext from './.open-next/worker.js';

// Next embeds the build's deployment ID in its prerendered HTML.
const deploymentId = studioHtml.match(/<html\b[^>]*\bdata-dpl-id="([^"]+)"/)?.[1];

const clerk = createClerkClient({
  publishableKey: env.NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY,
  secretKey: env.CLERK_SECRET_KEY,
});

async function studioUser(request) {
  if (env.NEXT_PUBLIC_CLERK_ENABLED === 'false') return null;
  const session = await clerk.authenticateRequest(request, {
    acceptsToken: 'session_token',
    authorizedParties: [new URL(request.url).origin],
  });
  if (!session.isAuthenticated) return null;
  const { userId } = session.toAuth();
  return userId ? clerk.users.getUser(userId) : null;
}

const worker = {
  async fetch(request, env, ctx) {
    // Leave server actions, article editors and all unrelated routes to OpenNext.
    if (request.method === 'GET' || request.method === 'HEAD') {
      const url = new URL(request.url);
      const { pathname } = url;
      if (pathname.startsWith('/_next/static/')) {
        const requestedId = request.headers.get('x-deployment-id') ?? url.searchParams.get('dpl');
        if (!requestedId || requestedId === deploymentId) {
          const response = await env.ASSETS.fetch(request);
          if (deploymentId && url.searchParams.get('dpl') === deploymentId && (response.ok || response.status === 304)) {
            const headers = new Headers(response.headers);
            headers.set('Cache-Control', 'public, max-age=31536000, immutable');
            return new Response(response.body, { status: response.status, headers });
          }
          return response;
        }
        // OpenNext forwards this request to the older version's workers.dev host.
        const headers = new Headers(request.headers);
        headers.delete('host');
        headers.delete('cloudflare-workers-version-overrides');
        return openNext.fetch(new Request(request, { headers }), env, ctx);
      }
      const isSearch = pathname === '/search' || pathname === '/search/';
      // Next selects the Flight response for the requested router state or segment.
      if (!request.headers.has('RSC') && (isSearch || pathname === '/studio' || pathname === '/studio/')) {
        return new Response(request.method === 'HEAD' ? null : isSearch ? searchHtml : studioHtml, {
          headers: {
            'Content-Type': 'text/html; charset=utf-8',
            'Speculation-Rules': '"/speculation-rules.json"',
            'Cache-Control': 'no-cache',
            Vary: 'RSC',
            ...(deploymentId ? { 'x-nextjs-deployment-id': deploymentId } : {}),
          },
        });
      }
      if (pathname === '/api/studio/articles') {
        return studioArticles(request, () => studioUser(request));
      }
    }
    return openNext.fetch(request, env, ctx);
  },
};

export default worker;
