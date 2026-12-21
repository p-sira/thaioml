import Link from 'next/link';
import { notFound } from 'next/navigation';
import { getUserRoles, requireUser } from '@/lib/auth';
import { canManageLibraryRedirects } from '@/lib/editorial-access';
import { loadStudioRedirects } from '@/lib/studio-redirects';
import RedirectForm from './RedirectForm';

export const dynamic = 'force-dynamic';
export const metadata = { title: 'Redirects | ThaiOML Studio', robots: { index: false, follow: false } };

export default async function StudioRedirectsPage() {
  const user = await requireUser('/studio/redirects');
  if (!canManageLibraryRedirects(getUserRoles(user))) notFound();
  const saved = await loadStudioRedirects().catch(() => null);
  return <main className="mx-auto w-full max-w-4xl space-y-6 px-6 py-8">
    <Link href="/studio" className="text-accent hover:underline">&lt; Back to Studio</Link>
    <h1 className="text-2xl font-bold">Redirects</h1>
    {saved ? <RedirectForm {...saved} />
      : <p role="alert">Redirects are unavailable. Reload to try again.</p>}
  </main>;
}
