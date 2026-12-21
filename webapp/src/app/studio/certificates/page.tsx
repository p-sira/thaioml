import Link from 'next/link';
import { notFound } from 'next/navigation';
import { requireUser } from '@/lib/auth';
import { certificateUser } from '@/lib/studio-certificates';
import { certificateSigningKey } from '@/lib/certificate-signatures';
import CertificateForm from './CertificateForm';

export const dynamic = 'force-dynamic';
export const metadata = { title: 'Certificates | ThaiOML Studio', robots: { index: false, follow: false } };

export default async function StudioCertificatesPage() {
  await requireUser('/studio/certificates');
  const user = await certificateUser().catch(() => null);
  if (!user) notFound();
  const signingEnabled = await certificateSigningKey().then(() => true, () => false);
  return <div className="mx-auto w-full max-w-3xl space-y-6 px-6 py-8">
    <Link href="/studio" className="text-accent">&lt; Back to Studio</Link>
    <h1 className="text-2xl font-bold">Certificates</h1>
    <div className="flex flex-wrap gap-4">
      <Link href="/studio/certificates/signature" prefetch={false} className="text-accent underline">Signature settings</Link>
      <Link href="/guidelines/certificate-guideline" className="text-accent underline">Certificate Guideline</Link>
    </div>
    <CertificateForm signingEnabled={signingEnabled} />
  </div>;
}
