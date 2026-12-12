import { clerkClient, currentUser, User } from '@clerk/nextjs/server';
import { notFound } from 'next/navigation';
import Link from 'next/link';
import { Building2, Mail, ExternalLink, Pencil } from 'lucide-react';
import { getUserRoles } from '@/lib/auth';
import contributionCounts from '../../../../.source/contributions.json';
import { readProfileCredentials, readPublicProfile } from '@/lib/user-profile';
import { canManageEditorialUsers } from '@/lib/editorial-roles';
import { buttonStyles } from '@/components/ui/Button';
import CredentialSettings from '@/components/profile/CredentialSettings';
import ProfileBadges from './ProfileBadges';
import ProfileContributions from './ProfileContributions';

export default async function UserProfilePage({ params }: { params: Promise<{ username: string }> }) {
  const { username } = await params;
  
  if (!username) {
    notFound();
  }
  
  const client = await clerkClient();
  let users: User[] = [];
  
  if (username.startsWith('user_')) {
    try {
      const user = await client.users.getUser(username);
      if (user) users = [user];
    } catch {
      // User not found by ID
    }
  }
  if (!users.length) {
    const response = await client.users.getUserList({ username: [username] });
    users = response.data || response;
  }
  
  if (!users || users.length === 0) {
    notFound();
  }
  
  const user = users[0];
  const name = `${user.firstName || ''} ${user.lastName || ''}`.trim() || user.username || 'Unknown';
  const profile = readPublicProfile(user.privateMetadata);
  const credentials = readProfileCredentials(user.privateMetadata);
  const roles = getUserRoles(user);
  const viewer = await currentUser();
  const isOwner = viewer?.id === user.id;
  const canManageCredentials = viewer && !isOwner && canManageEditorialUsers(getUserRoles(viewer));
  const hasDetails = profile.bio || profile.affiliations.length > 0 || profile.links.length > 0 || profile.contactEmail;
  
  const usernameKey = user.username?.toLowerCase() ?? '';
  const total = Object.hasOwn(contributionCounts, usernameKey)
    ? (contributionCounts as Record<string, number>)[usernameKey] : 0;
  
  return (
    <div className="w-full max-w-6xl mx-auto px-4 sm:px-6 lg:px-8 py-8 sm:py-12">
      <div className="grid items-start gap-6 lg:grid-cols-[minmax(0,21rem)_minmax(0,1fr)] lg:gap-8">
        <div className="min-w-0 space-y-4">
          <section aria-label="Profile" className="rounded-xl border border-border bg-background p-5 sm:p-6">
            <div className="flex items-center gap-4 lg:flex-col lg:items-start">
              {user.imageUrl ? (
                <img src={user.imageUrl} alt="" className="size-20 lg:size-24 rounded-full border border-border object-cover shrink-0" />
              ) : (
                <div aria-hidden="true" className="size-20 lg:size-24 rounded-full bg-surface text-foreground-strong flex items-center justify-center text-3xl font-semibold shrink-0">
                  {name.charAt(0).toUpperCase()}
                </div>
              )}
              <div className="min-w-0">
                <div className="flex min-w-0 flex-wrap items-baseline gap-x-2 gap-y-0.5">
                  <h1 className="min-w-0 text-2xl sm:text-3xl font-bold text-foreground-strong tracking-tight wrap-break-word">{name}</h1>
                  {user.username && <p className="min-w-0 text-sm text-foreground-muted wrap-break-word">@{user.username}</p>}
                </div>
                <ProfileBadges credentials={credentials} isAdmin={roles.includes('admin')} roles={roles} />
              </div>
            </div>
            {credentials.specialties.length > 0 && (
              <p className="mt-2.5 text-sm leading-relaxed text-foreground wrap-break-word">
                <span className="text-foreground-muted">Verified specialties:</span> {credentials.specialties.join(' · ')}
              </p>
            )}
            {isOwner && (
              <Link href="/settings#/public-profile" className={buttonStyles({ variant: 'secondary', size: 'sm', className: 'mt-4 w-full sm:w-auto lg:w-full' })}>
                <Pencil size={14} aria-hidden="true" /> Edit profile
              </Link>
            )}

            {hasDetails && (
              <div className="mt-5 pt-5 border-t border-border space-y-5 text-sm leading-relaxed">
                {profile.bio && (
                  <div>
                    <h2 className="font-semibold text-foreground-strong mb-1.5">About</h2>
                    <p className="whitespace-pre-wrap wrap-break-word">{profile.bio}</p>
                  </div>
                )}
                {profile.affiliations.length > 0 && (
                  <div>
                    <h2 className="font-semibold text-foreground-strong mb-1.5">Affiliations</h2>
                    <ul className="space-y-2">
                      {profile.affiliations.map(value => (
                        <li key={value} className="flex items-start gap-2 text-foreground-muted">
                          <Building2 size={16} className="shrink-0 mt-0.5" aria-hidden="true" />
                          <span className="min-w-0 wrap-break-word">{value}</span>
                        </li>
                      ))}
                    </ul>
                  </div>
                )}
                {profile.links.length > 0 && (
                  <div>
                    <h2 className="font-semibold text-foreground-strong mb-1.5">Links</h2>
                    <ul className="space-y-2">
                      {profile.links.map(url => (
                        <li key={url}>
                          <a href={url} rel="nofollow ugc noopener noreferrer" target="_blank" className="flex items-start gap-2 text-accent hover:underline underline-offset-4">
                            <ExternalLink size={15} className="shrink-0 mt-0.5" aria-hidden="true" />
                            <span className="min-w-0 wrap-anywhere">{url.replace(/^https?:\/\//i, '')}</span>
                          </a>
                        </li>
                      ))}
                    </ul>
                  </div>
                )}
                {profile.contactEmail && (
                  <div>
                    <h2 className="font-semibold text-foreground-strong mb-1.5">Contact</h2>
                    <a href={`mailto:${encodeURIComponent(profile.contactEmail).replace('%40', '@')}`} className="flex items-start gap-2 text-accent hover:underline underline-offset-4">
                      <Mail size={16} className="shrink-0 mt-0.5" aria-hidden="true" />
                      <span className="min-w-0 wrap-anywhere">{profile.contactEmail}</span>
                    </a>
                  </div>
                )}
              </div>
            )}
          </section>
          {canManageCredentials && <CredentialSettings userId={user.id} credentials={credentials} />}
        </div>

        <ProfileContributions key={usernameKey} username={usernameKey} total={total} />
      </div>
    </div>
  );
}
