/** @jest-environment node */

import { POST } from '@/app/api/chat/route';

test('returns an uncached unavailable response while Ask the Library is paused', async () => {
  const response = POST();
  expect(response.status).toBe(503);
  expect(response.headers.get('Cache-Control')).toBe('no-store');
  await expect(response.text()).resolves.toMatch(/temporarily unavailable/i);
});
