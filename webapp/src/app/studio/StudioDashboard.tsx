'use client';

import { useUser } from '@clerk/nextjs';
import { redirect } from 'next/navigation';
import { editorialRoleFlags, isEditorialRole, rolesFromMetadata } from '@/lib/editorial-access';
import AccessRestricted from './AccessRestricted';
import DashboardLoader from './DashboardLoader';
import NewArticleForm from './NewArticleForm';

const signIn = '/sign-in?redirect_url=%2Fstudio';

function SignedInDashboard() {
  const { isLoaded, user } = useUser();
  if (!isLoaded) return <p role="status" className="p-6">Loading ThaiOML Studio…</p>;
  if (!user) redirect(signIn);

  // These flags control presentation only. Each batch checks fresh Clerk metadata.
  const roles = rolesFromMetadata(user.publicMetadata).filter(isEditorialRole).sort();
  const permissions = editorialRoleFlags(roles);
  if (!permissions || !user.username) return <AccessRestricted />;
  return (
    <DashboardLoader
      key={JSON.stringify([user.id, user.username, roles])}
      historyUserId={user.id}
      currentUser={user.username}
      {...permissions}
      newArticleForm={permissions.isEditor || permissions.isAuthor ? <NewArticleForm /> : undefined}
    />
  );
}

export default function StudioDashboard() {
  if (process.env.NEXT_PUBLIC_CLERK_ENABLED === 'false') redirect(signIn);
  return <SignedInDashboard />;
}
