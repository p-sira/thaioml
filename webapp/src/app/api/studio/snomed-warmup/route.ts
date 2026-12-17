import { auth } from '@clerk/nextjs/server';
import { getBackendUrl } from '@/lib/backend-url';

export async function POST(request: Request) {
  // The editor sends a same-origin request. Reject cross-site browser requests.
  if (request.headers.get('Sec-Fetch-Site') === 'cross-site') {
    return new Response(null, { status: 403 });
  }

  const backendUrl = getBackendUrl();
  if (!backendUrl) return new Response(null, { status: 503 });

  try {
    const session = await auth();
    const token = await session.getToken({ template: 'jwt-ask-library' });
    if (!token) return new Response(null, { status: 401 });

    const response = await fetch(`${backendUrl}/snomed-warmup`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${token}` },
      signal: AbortSignal.timeout(40_000),
      redirect: 'error',
    });
    await response.body?.cancel();
    return new Response(null, {
      status: [204, 401, 403].includes(response.status) ? response.status : 503,
    });
  } catch {
    return new Response(null, { status: 503 });
  }
}
