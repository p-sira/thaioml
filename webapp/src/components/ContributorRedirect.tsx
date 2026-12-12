'use client';

import { useUser } from '@clerk/nextjs';
import { redirect } from 'next/navigation';
import { editorialRoleFlags, rolesFromMetadata } from '@/lib/editorial-access';

function ClerkContributorRedirect() {
  const { isLoaded, user } = useUser();
  if (isLoaded && user && editorialRoleFlags(rolesFromMetadata(user.publicMetadata))) {
    redirect('/studio');
  }
  return null;
}

export default function ContributorRedirect() {
  if (process.env.NEXT_PUBLIC_CLERK_ENABLED === 'false') return null;
  return <ClerkContributorRedirect />;
}
