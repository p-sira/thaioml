import Link from 'next/link';
import { notFound } from 'next/navigation';
import { requireUser } from '@/lib/auth';
import { ArticleInputError } from '@/lib/article-input-error';
import { certificateId, signerTitles } from '@/lib/certificate-policy';
import { openStudioCertificate } from '@/lib/studio-certificates';
import CertificateDetails from '../CertificateDetails';
import CertificateControls from '../CertificateControls';

export const dynamic = 'force-dynamic';
export const metadata = { title: 'Certificate | ThaiOML Studio', robots: { index: false, follow: false } };

export default async function StudioCertificatePage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  if (!certificateId.test(id)) notFound();
  await requireUser(`/studio/certificates/${id}`);
  const certificate = await openStudioCertificate(id).catch(error => {
    if (error instanceof ArticleInputError && error.httpStatus === 403) return null;
    return 'unavailable' as const;
  });
  if (!certificate) notFound();
  return <div className="mx-auto w-full max-w-3xl space-y-6 px-6 py-8">
    <Link href="/studio/certificates" className="text-accent">Back to Certificates</Link>
    {certificate === 'unavailable' ? <p role="alert">Studio certificates are unavailable. Please try again.</p> : <>
      <h1 className="text-2xl font-bold">{certificate.revoked ? 'Revoked' : certificate.issuedAt ? 'Issued' : 'Awaiting cosignature'}</h1>
      <section className="space-y-4 rounded-lg border border-border p-5">
        <CertificateDetails award={certificate.award} evidence={certificate.evidence} />
        <h2 className="font-semibold">Approved by</h2>
        <ul>{certificate.signers.map(signer => <li key={signer.rank}>{signer.name} · {signerTitles[signer.rank]}</li>)}</ul>
        {certificate.issuedAt ? <a className="text-accent underline" href={`/certificates/${id}`}>Open public verification link</a> :
          <div className="space-y-1">
            <p>Share this Studio link with the eligible cosigner.</p>
            <code className="break-all">/studio/certificates/{id}</code>
          </div>}
      </section>
      <CertificateControls id={id} ranks={certificate.ranks} canRevoke={certificate.canRevoke && !certificate.revoked} />
    </>}
  </div>;
}
