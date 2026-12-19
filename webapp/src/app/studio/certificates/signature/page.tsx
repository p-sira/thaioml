import Link from 'next/link';
import { notFound } from 'next/navigation';
import { requireUser } from '@/lib/auth';
import { ArticleInputError } from '@/lib/article-input-error';
import { openSignatureSettings } from '@/lib/studio-certificates';
import SignaturePad from './SignaturePad';

export const dynamic = 'force-dynamic';
export const metadata = { title: 'Signature settings | ThaiOML Studio', robots: { index: false, follow: false } };

export default async function SignatureSettingsPage() {
  await requireUser('/studio/certificates/signature');
  const saved = await openSignatureSettings().catch(error => {
    if (error instanceof ArticleInputError && error.httpStatus === 403) notFound();
    return 'unavailable' as const;
  });
  return <div className="mx-auto w-full max-w-3xl space-y-6 px-6 py-8">
    <Link href="/studio/certificates" className="text-accent">Back to Certificates</Link>
    <h1 className="text-2xl font-bold">Handwritten signature</h1>
    {saved === 'unavailable' ? <p role="alert">Signature settings are unavailable. Please try again.</p> :
      <SignaturePad key={saved?.revision ?? 'empty'} saved={saved} />}
  </div>;
}
