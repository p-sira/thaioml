'use client';

import { useUser } from '@clerk/nextjs';
import { redirect } from 'next/navigation';
import { editorialActor, editorialRoleFlags, newEditorialArticleLabels } from '@/lib/editorial-access';
import DashboardClient from './DashboardClient';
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
  if (!permissions) return <DashboardClient key={user.id} currentUser={user.id} actor={actor}
    articles={[]} isAdmin={false} isEditor={false} isAuthor={false} isReviewer={false} isStudentReviewer={false}
    browseOnly />;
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
