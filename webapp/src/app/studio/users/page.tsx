import Link from 'next/link';
import { redirect } from 'next/navigation';
import { clerkClient, type User } from '@clerk/nextjs/server';
import { ArrowLeft, Users } from 'lucide-react';
import { requireEditorialUser, getUserRoles } from '@/lib/auth';
import { editorialFolderValues } from '@/lib/editorial-folders';
import { assignableEditorialRoles, canAssignEditorialRole, canManageEditorialUsers } from '@/lib/editorial-roles';
import { Button } from '@/components/ui/Button';
import { FormField, fieldStyles } from '@/components/ui/FormField';
import CredentialSettings from '@/components/profile/CredentialSettings';
import { readProfileCredentials } from '@/lib/user-profile';
import RoleAssignment from './RoleAssignment';
import SectionAssignment from './SectionAssignment';

export const dynamic = 'force-dynamic';

export default async function StudioUsersPage({ searchParams }: { searchParams: Promise<{ q?: string | string[] }> }) {
  const { user: actor } = await requireEditorialUser('/studio/users');
  const actorRoles = getUserRoles(actor);
  if (!canManageEditorialUsers(actorRoles)) redirect('/studio');

  const { q } = await searchParams;
  const query = typeof q === 'string' ? q.trim() : '';
  let users: User[] = [];
  let error = '';
  let more = false;
  if (query.length > 100) {
    error = 'Search must contain at most 100 characters.';
  } else if (query) {
    try {
      const client = await clerkClient();
      const result = await client.users.getUserList({ query, limit: 20 });
      users = result.data.filter(user => user.username);
      more = result.totalCount > result.data.length;
    } catch {
      error = 'Could not search users. Please try again.';
    }
  }

  return (
    <main className="max-w-3xl mx-auto w-full px-6 py-8 space-y-6">
      <Link href="/studio" className="inline-flex items-center gap-2 text-sm text-accent"><ArrowLeft className="w-4 h-4" aria-hidden="true" /> Back to Studio</Link>
      <div className="space-y-2">
        <h1 className="text-xl font-bold text-foreground-strong flex items-center gap-2"><Users className="w-5 h-5" aria-hidden="true" /> Manage Users</h1>
        <p className="text-sm text-foreground-muted">Assign contributor roles and editorial sections, and verify medical credentials. Verify medical student status or relevant professional qualifications before assigning review roles. Inform contributors that published credits make their names and profiles public; see the <Link href="/privacy-policy" className="underline">Privacy Policy</Link>.</p>
      </div>
      <form action="/studio/users" method="get" className="flex flex-wrap items-end gap-2">
        <FormField label="Search users" htmlFor="user-search" className="flex-1 min-w-[min(12rem,100%)]">
          <input id="user-search" name="q" type="search" defaultValue={query} placeholder="Name or username" maxLength={100} required className={fieldStyles} />
        </FormField>
        <Button type="submit">Search</Button>
      </form>
      {error ? <p role="alert" className="text-sm">{error}</p> : query && <>
        <p role="status" className="text-sm text-foreground-muted">{users.length ? `${users.length} matching accounts${more ? ' shown. Refine your search for more specific results.' : '.'}` : 'No matching accounts with usernames.'}</p>
        {users.map(user => {
          const roles = getUserRoles(user);
          const isSelf = actor.id === user.id;
          const roleOptions = assignableEditorialRoles.filter(([role]) => canAssignEditorialRole(actorRoles, role, isSelf));
          return <article key={`${query}:${user.id}`} className="rounded-lg border border-border bg-background p-4 space-y-3 wrap-anywhere">
            <h2 className="font-semibold text-foreground-strong">{[user.firstName, user.lastName].filter(Boolean).join(' ') || user.username} <span className="text-sm font-normal text-foreground-muted">@{user.username}</span></h2>
            <RoleAssignment userId={user.id} initialRoles={roles} roleOptions={roleOptions} />
            {roles.includes('section_editor') && <SectionAssignment userId={user.id} isSelf={isSelf}
              initialSections={editorialFolderValues(user.publicMetadata.editorialSections)} />}
            {!isSelf && <CredentialSettings userId={user.id} credentials={readProfileCredentials(user.privateMetadata)} />}
          </article>;
        })}
      </>}
    </main>
  );
}
