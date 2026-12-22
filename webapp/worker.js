import { pageParts } from './src/lib/library-page';
import { Buffer } from 'node:buffer';
import libraryPages from './.open-next/library-pages.json';
import { env } from 'cloudflare:workers';
import { createClerkClient } from '@clerk/backend';
import { publishedMediaRedirect } from './src/lib/published-media-redirect';
import { reloadMessage } from './src/lib/studio-version';
import { studioArticles } from './src/lib/studio-articles';
import studioHtml from './.next/server/app/studio.html';
import studioTree from './.next/server/app/studio.segments/_tree.segment.rsc';
import studioPage from './.next/server/app/studio.segments/studio/__PAGE__.segment.rsc';
import searchHtml from './.next/server/app/search.html';
import openNext from './.open-next/worker.js';

// Next embeds the build's deployment ID in its prerendered HTML.
const deploymentId = studioHtml.match(/<html\b[^>]*\bdata-dpl-id="([^"]+)"/)?.[1];

const studioSegments = new Map([
  ['/_tree', studioTree],
  ['/studio/__PAGE__', studioPage],
]);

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

// Keep the request body streamed across the binding. Clerk, OpenNext and
// GitHub run inside the object, which stores no session or article state.
export class StudioArticle {
  constructor(ctx, env) {
    this.ctx = ctx;
    this.env = env;
  }

  fetch(request) {
    if (new URL(request.url).pathname === '/api/studio/articles') {
      return studioArticles(request, () => studioUser(request));
    }
    return openNext.fetch(request, this.env, this.ctx);
  }
}

async function libraryResponse(request, assets, path) {
  const asset = await assets.fetch(new URL('/cdn-cgi/library' + path + '.jsonl', request.url));
  if (asset.status === 404) return;
  if (!asset.ok) return new Response(null, { status: 502 });
  const rsc = request.headers.get('RSC') === '1';
  const segment = rsc && request.headers.get('Next-Router-Segment-Prefetch');
  const headers = {
    'Content-Type': rsc ? 'text/x-component' : 'text/html; charset=utf-8',
    'Cache-Control': 'no-cache',
    Vary: 'rsc, next-router-state-tree, next-router-prefetch, next-router-segment-prefetch',
    'x-nextjs-prerender': '1',
    ...(deploymentId ? { 'x-nextjs-deployment-id': deploymentId } : {}),
  };
  if (!rsc) headers['Speculation-Rules'] = '"/speculation-rules.json"';
  if (segment) headers['x-nextjs-postponed'] = '2';
  if (request.method === 'HEAD' && !segment) {
    await asset.body?.cancel();
    return new Response(null, { headers });
  }
  const parts = pageParts(new Uint8Array(await asset.arrayBuffer()), rsc ? segment || 'flight' : 'html');
  if (!parts || (segment && !segment.startsWith('/'))) return new Response(null, { status: 204, headers });
  if (request.method === 'HEAD') return new Response(null, { headers });
  const text = parts.map(part => typeof part === 'number' ? libraryPages.resources[part] : part).join('');
  const body = rsc ? Buffer.from(text, 'latin1') : text;
  return new Response(body, { headers });
}

const worker = {
  async fetch(request, env, ctx) {
    const url = new URL(request.url);
    const { pathname } = url;
    const read = request.method === 'GET' || request.method === 'HEAD';
    const path = pathname.replace(/\/$/, '');
    if (read && (/^\/articles\/[A-Za-z0-9][A-Za-z0-9_-]*$/.test(path) || libraryPages.docs.includes(path))) {
      const response = await libraryResponse(request, env.ASSETS, path);
      if (response) return response;
    }
    if (read && pathname === '/api/studio/version') {
      return new Response(null, { status: 204, headers: {
        'Cache-Control': 'no-store', 'x-nextjs-deployment-id': deploymentId,
      } });
    }

    const clientId = request.headers.get('x-deployment-id');
    const studio = pathname === '/studio' || pathname.startsWith('/studio/');
    const upload = pathname === '/api/media' || pathname === '/api/media/';
    if (request.method === 'POST' && (studio || upload) && deploymentId && clientId !== deploymentId) {
      const headers = { 'Cache-Control': 'no-store', 'x-nextjs-deployment-id': deploymentId };
      return upload
        ? Response.json({ code: 'studio_reload_required', error: reloadMessage }, { status: 409, headers })
        : new Response(reloadMessage, { status: 409, headers: { ...headers, 'Content-Type': 'text/plain' } });
    }

    const requestedId = clientId ?? url.searchParams.get('dpl');
    // This Worker implements a Durable Object, so older workers.dev version URLs
    // do not exist. Let Next return the current deployment ID on navigation.
    if (studio && read && requestedId && requestedId !== deploymentId) {
      const headers = new Headers(request.headers);
      headers.delete('x-deployment-id');
      url.searchParams.delete('dpl');
      request = new Request(url, { headers, method: request.method, redirect: 'manual' });
    }
    const studioRoute = pathname.startsWith('/studio/editorial/') || pathname.startsWith('/studio/concept/') ||
      pathname === '/studio/certificates' || pathname.startsWith('/studio/certificates/') ||
      pathname === '/studio/users' || pathname === '/studio/redirects';
    const mediaRead = read && pathname.startsWith('/api/media/');
    if (mediaRead) {
      const redirect = publishedMediaRedirect(pathname, url.searchParams);
      if (redirect) return redirect;
    }
    const heavyRequest = (studioRoute && (read || request.method === 'POST')) ||
      (read && (pathname === '/api/users' || pathname === '/api/trending' || pathname === '/api/studio/missing-articles')) || mediaRead ||
      (request.method === 'POST' && (upload || pathname === '/api/studio/snomed-warmup'));
    if (heavyRequest || (read && pathname === '/api/studio/articles')) {
      return env.STUDIO_ARTICLE.getByName(pathname).fetch(request, { redirect: 'manual' });
    }
    if (read) {
      if (pathname.startsWith('/_next/static/')) {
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
      const isStudio = pathname === '/studio' || pathname === '/studio/';
      const isSearch = pathname === '/search' || pathname === '/search/';
      const headers = request.headers;
      // Only the two build-time segments of the public dashboard can skip OpenNext.
      if (isStudio && request.method === 'GET' && deploymentId &&
          headers.get('x-deployment-id') === deploymentId &&
          headers.get('RSC') === '1' && headers.get('Next-Router-Prefetch') === '1' &&
          !headers.has('Next-Router-State-Tree') && url.searchParams.size === 1 && url.searchParams.get('_rsc')) {
        const body = studioSegments.get(headers.get('Next-Router-Segment-Prefetch'));
        if (body) {
          return new Response(body, {
            headers: {
              'Content-Type': 'text/x-component',
              'Cache-Control': 'private, no-store',
              Vary: 'rsc, next-router-state-tree, next-router-prefetch, next-router-segment-prefetch',
              'x-nextjs-deployment-id': deploymentId,
              'x-nextjs-postponed': '2',
              'x-nextjs-prerender': '1',
            },
          });
        }
      }
      if (!headers.has('RSC') && (isSearch || (isStudio && !headers.has('Next-Router-Segment-Prefetch')))) {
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
    }
    return openNext.fetch(request, env, ctx);
  },
};

export default worker;
