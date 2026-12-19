'use client';

import Link from 'next/link';
import { buttonStyles } from '@/components/ui/Button';
import { canUseCertificates } from '@/lib/certificate-policy';
import { useUser } from '@clerk/nextjs';
import { redirect } from 'next/navigation';
import { editorialActor, editorialRoleFlags, newEditorialArticleLabels } from '@/lib/editorial-access';
import AccessRestricted from './AccessRestricted';
import DashboardLoader from './DashboardLoader';
import NewArticleForm from './NewArticleForm';

const signIn = '/sign-in?redirect_url=%2Fstudio';

function SignedInDashboard() {
  const { isLoaded, user } = useUser();
  if (!isLoaded) return <p role="status" className="p-6">Loading ThaiOML Studio…</p>;
  if (!user) redirect(signIn);

  // These flags control presentation only. Each batch checks fresh Clerk metadata.
  const actor = editorialActor(user.id, user.publicMetadata);
  const permissions = editorialRoleFlags(actor.roles);
  if (!permissions) return canUseCertificates(actor.roles)
    ? <div className="mx-auto w-full max-w-3xl space-y-4 px-6 py-8">
      <h1 className="text-2xl font-bold">Studio</h1>
      <Link href="/studio/certificates" prefetch={false} className={buttonStyles({ variant: 'secondary' })}>Certificates</Link>
    </div>
    : <AccessRestricted />;
  return (
    <DashboardLoader
      key={JSON.stringify([user.id, actor])}
      historyUserId={user.id}
      currentUser={user.id}
      actor={actor}
      {...permissions}
      newArticleForm={newEditorialArticleLabels(actor) !== null ? <NewArticleForm /> : undefined}
    />
  );
}

export default function StudioDashboard() {
  if (process.env.NEXT_PUBLIC_CLERK_ENABLED === 'false') redirect(signIn);
  return <SignedInDashboard />;
}
