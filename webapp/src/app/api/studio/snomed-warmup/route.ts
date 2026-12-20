import { auth } from '@clerk/nextjs/server';
import { getBackendUrl } from '@/lib/backend-url';

export async function POST(request: Request) {
  // The editor sends a same-origin request. Reject cross-site browser requests.
  if (request.headers.get('Sec-Fetch-Site') === 'cross-site') {
    return new Response(null, { status: 403 });
  }

  const backendUrl = getBackendUrl();
  if (!backendUrl) return new Response(null, { status: 503 });

  let token: string | null;
  try {
    const session = await auth();
    token = await session.getToken({ template: 'jwt-ask-library' });
  } catch {
    console.warn('SNOMED warm-up failed to obtain a Clerk token');
    return new Response(null, { status: 503 });
  }
  if (!token) return new Response(null, { status: 401 });

  try {
    const response = await fetch(`${backendUrl}/snomed-warmup`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${token}` },
      signal: AbortSignal.timeout(40_000),
      redirect: 'manual',
    });
    await response.body?.cancel();
    if ([204, 401, 403].includes(response.status)) {
      return new Response(null, { status: response.status });
    }
    console.warn('SNOMED warm-up received an unexpected backend status', response.status);
    return new Response(null, { status: 503 });
  } catch (error) {
    const timedOut = error instanceof Error && error.name === 'TimeoutError';
    console.warn(timedOut ? 'SNOMED warm-up backend request timed out' : 'SNOMED warm-up backend request failed');
    return new Response(null, { status: 503 });
  }
}
