import { auth } from '@clerk/nextjs/server';
import { NextResponse } from 'next/server';
import { z } from 'zod';
import { backendConfigurationError, getBackendUrl } from '@/lib/backend-url';

const chatRequest = z.object({
  messages: z.array(z.object({
    role: z.enum(['user', 'assistant']),
    content: z.string(),
  })).min(1).refine(messages => {
    const latest = messages.at(-1);
    return latest?.role === 'user' && Boolean(latest.content.trim());
  }),
  session_id: z.string().nullish(),
});

const chatResponse = z.object({ answer: z.string() });

function chatError(requestId: string, status: number) {
  console.error('Chat request failed', { requestId, status });
  return new NextResponse('Chat request failed', { status, headers: { 'X-Request-Id': requestId } });
}

export async function POST(req: Request) {
  const requestId = crypto.randomUUID();
  try {
    const { userId, getToken } = await auth();
    if (!userId) {
      return new NextResponse('Unauthorized', { status: 401 });
    }

    const backendUrl = getBackendUrl();
    if (!backendUrl) return new NextResponse(backendConfigurationError, { status: 503 });

    const token = await getToken({ template: 'jwt-ask-library' });
    if (!token) return new NextResponse('Unauthorized', { status: 401 });

    const body = chatRequest.safeParse(await req.json().catch(() => null));
    if (!body.success) return new NextResponse('Invalid chat request', { status: 400 });

    const response = await fetch(`${backendUrl}/chat`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'Authorization': `Bearer ${token}`,
        'X-Request-Id': requestId,
      },
      body: JSON.stringify(body.data),
    });

    if (!response.ok) {
      await response.body?.cancel().catch(() => {});
      return chatError(requestId, response.status >= 400 ? response.status : 502);
    }

    const data = chatResponse.safeParse(await response.json().catch(() => null));
    return data.success ? NextResponse.json(data.data) : chatError(requestId, 502);
  } catch {
    return chatError(requestId, 500);
  }
}
