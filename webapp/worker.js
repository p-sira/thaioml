import { env } from 'cloudflare:workers';
import { createClerkClient } from '@clerk/backend';
import { studioArticles } from './src/lib/studio-articles';
import studioHtml from './.next/server/app/studio.html';
import studioFlight from './.next/server/app/studio.rsc';
import openNext from './.open-next/worker.js';

export * from './.open-next/worker.js';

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
  fetch(request, env, ctx) {
    // Leave server actions, article editors and all unrelated routes to OpenNext.
    if (request.method === 'GET' || request.method === 'HEAD') {
      const { pathname } = new URL(request.url);
      if (pathname === '/studio' || pathname === '/studio/') {
        const flight = request.headers.get('RSC') === '1';
        return new Response(request.method === 'HEAD' ? null : flight ? studioFlight : studioHtml, {
          headers: {
            'Content-Type': flight ? 'text/x-component' : 'text/html; charset=utf-8',
            'Cache-Control': 'no-cache',
            Vary: 'RSC',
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
