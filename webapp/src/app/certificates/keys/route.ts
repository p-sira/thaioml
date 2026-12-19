import { trustedCertificateKeys } from '@/lib/certificate-signatures';

export const dynamic = 'force-dynamic';

export function GET() {
  const headers = { 'Cache-Control': 'no-store', 'X-Robots-Tag': 'noindex', 'X-Content-Type-Options': 'nosniff' };
  try {
    return Response.json({ keys: trustedCertificateKeys() }, { headers });
  } catch {
    return Response.json({ status: 'Verification unavailable' }, { status: 503, headers });
  }
}
