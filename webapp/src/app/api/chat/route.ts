export function POST() {
  return new Response('Ask the Library is temporarily unavailable.', {
    status: 503,
    headers: { 'Cache-Control': 'no-store' },
  });
}
