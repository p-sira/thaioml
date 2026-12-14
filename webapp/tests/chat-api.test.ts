/** @jest-environment node */

import { auth } from '@clerk/nextjs/server';
import { POST } from '@/app/api/chat/route';

jest.mock('@clerk/nextjs/server', () => ({ auth: jest.fn() }));

const getToken = jest.fn();
const validBody = { messages: [{ role: 'user', content: 'Sample question' }], session_id: null };

function request(body = JSON.stringify(validBody)) {
  return new Request('https://example.invalid/api/chat', { method: 'POST', body });
}

function mockSession(userId: string | null) {
  jest.mocked(auth).mockResolvedValue({ userId, getToken } as unknown as Awaited<ReturnType<typeof auth>>);
}

beforeEach(() => {
  jest.replaceProperty(process, 'env', {
    ...process.env,
    BACKEND_URL: 'https://backend.example.invalid/',
    NEXT_PUBLIC_API_URL: '',
  });
  mockSession('user_test');
  getToken.mockResolvedValue('template-token');
  jest.spyOn(global, 'fetch').mockResolvedValue(Response.json({ answer: 'Sample answer' }));
});

afterEach(() => {
  jest.restoreAllMocks();
  jest.resetAllMocks();
});

test('requires a session and the Clerk template token', async () => {
  mockSession(null);
  expect((await POST(request())).status).toBe(401);
  expect(getToken).not.toHaveBeenCalled();
  mockSession('user_test');
  getToken.mockResolvedValue(null);
  expect((await POST(request())).status).toBe(401);
  expect(fetch).not.toHaveBeenCalled();
});

test.each(['', 'not a URL'])('reports missing or invalid backend configuration', async backendUrl => {
  process.env.BACKEND_URL = backendUrl;
  const response = await POST(request());
  expect(response.status).toBe(503);
  expect(await response.text()).toContain('has not been configured');
  expect(fetch).not.toHaveBeenCalled();
});

test.each(['{', '{}', '{"messages":[{"role":"system","content":"Sample"}]}'])('rejects invalid chat JSON %s', async body => {
  expect((await POST(request(body))).status).toBe(400);
  expect(fetch).not.toHaveBeenCalled();
});

test('forwards validated chat data and the JWT to the configured backend', async () => {
  process.env.NEXT_PUBLIC_API_URL = 'https://legacy.example.invalid';
  const response = await POST(request(JSON.stringify({ ...validBody, extra: 'ignored' })));
  expect(getToken).toHaveBeenCalledWith({ template: 'jwt-ask-library' });
  expect(fetch).toHaveBeenCalledWith('https://backend.example.invalid/chat', expect.objectContaining({
    body: JSON.stringify(validBody),
    headers: expect.objectContaining({ Authorization: 'Bearer template-token' }),
  }));
  expect(await response.json()).toEqual({ answer: 'Sample answer' });
});

test('preserves backend role denials without logging or returning response details', async () => {
  const details = 'Sensitive sample from the request';
  jest.mocked(fetch).mockResolvedValue(new Response(details, { status: 403 }));
  const log = jest.spyOn(console, 'error').mockImplementation(() => {});
  const response = await POST(request());
  expect(response.status).toBe(403);
  const requestId = response.headers.get('X-Request-Id');
  expect(requestId).toEqual(expect.any(String));
  expect(log).toHaveBeenCalledTimes(1);
  expect(log).toHaveBeenCalledWith('Chat request failed', { requestId, status: 403 });
  expect(await response.text()).not.toContain(details);
});
