import { clerkClient, currentUser } from '@clerk/nextjs/server';
import { cache } from 'react';
import type { Metadata } from 'next';
import { notFound, redirect } from 'next/navigation';
import Link from 'next/link';
import { Building2, Mail, ExternalLink, Pencil } from 'lucide-react';
import { editorialUserId, isEditorialRole } from '@/lib/editorial-access';
import { getUserRoles } from '@/lib/auth';
import { isPublicProfile, publishedContributionCount } from '@/lib/profile-visibility';
import { publicContributorId } from '@/lib/public-contributor-identity';
import { profileIdentifier, profileUsername, readProfileCredentials, readPublicProfile } from '@/lib/user-profile';
import { canManageEditorialUsers } from '@/lib/editorial-roles';
import { buttonStyles } from '@/components/ui/Button';
import CredentialSettings from '@/components/profile/CredentialSettings';
import ProfileBadges from './ProfileBadges';
import ProfileContributions from './ProfileContributions';
import ShareLink from '@/components/ShareLink';
import { profileSocialMetadata } from '@/lib/social-metadata';

export const dynamic = 'force-dynamic';

const getProfile = cache(async (identifier: string) => {
  const isId = editorialUserId.test(identifier);
  if (!isId && !profileUsername.test(identifier)) notFound();

  const { users } = await clerkClient();
  const targetId = publicContributorId(identifier);
  const user = isId
    ? await users.getUser(targetId).catch((error: unknown) => {
      if (error && typeof error === 'object' && 'status' in error && error.status === 404) notFound();
      throw error;
    })
    : (await users.getUserList({ username: [identifier], limit: 1 })).data.find(
      candidate => candidate.username?.toLowerCase() === identifier.toLowerCase(),
    );
  if (!user || (isId && user.id !== targetId)) notFound();
  const isPublic = isPublicProfile(user);
  if (!isPublic && (await currentUser())?.id !== user.id) notFound();
  const canonicalIdentifier = profileIdentifier(user);
  if (identifier !== canonicalIdentifier) redirect(`/user/${encodeURIComponent(canonicalIdentifier)}`);
  const total = publishedContributionCount(user.id);
  const name = `${user.firstName || ''} ${user.lastName || ''}`.trim() || user.username || 'Unknown';
  const profile = readPublicProfile(user.privateMetadata);
  return { user, name, profile, total, isPublic };
});

type ProfilePageProps = { params: Promise<{ userId: string }> };

export async function generateMetadata({ params }: ProfilePageProps): Promise<Metadata> {
  const { userId } = await params;
  const { user, name, profile, total, isPublic } = await getProfile(userId);
  if (!isPublic) return { title: 'Private profile | ThaiOML', robots: { index: false, follow: false } };
  return profileSocialMetadata({ userId: profileIdentifier(user), name, bio: profile.bio, total: getUserRoles(user).some(isEditorialRole) ? total : 0, imageUrl: user.hasImage ? user.imageUrl : undefined });
}

export default async function UserProfilePage({ params }: ProfilePageProps) {
  const { userId } = await params;
  const { user, name, profile, total, isPublic } = await getProfile(userId);
  const credentials = readProfileCredentials(user.privateMetadata);
  const roles = getUserRoles(user);
  const showContributions = roles.some(isEditorialRole);
  const viewer = isPublic ? await currentUser() : user;
  const isOwner = viewer?.id === user.id;
  const canManageCredentials = viewer && !isOwner && canManageEditorialUsers(getUserRoles(viewer));
  const hasDetails = profile.bio || profile.affiliations.length > 0 || profile.links.length > 0 || profile.contactEmails.length > 0;
  
  return (
    <div className="w-full max-w-6xl mx-auto px-4 sm:px-6 lg:px-8 py-8 sm:py-12">
      <div className={showContributions ? 'grid items-start gap-6 lg:grid-cols-[minmax(0,21rem)_minmax(0,1fr)] lg:gap-8' : 'mx-auto max-w-xl'}>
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
              <Link href="/settings#/profile" className={buttonStyles({ variant: 'secondary', size: 'sm', className: 'mt-4 w-full sm:w-auto lg:w-full' })}>
                <Pencil size={14} aria-hidden="true" /> Edit profile
              </Link>
            )}
            {isPublic ? <div className="mt-4 flex flex-wrap items-center gap-2">
              <ShareLink title={`${name} | ThaiOML`} path={`/user/${user.id}`} mode="profile" />
            </div> : <p className="mt-4 text-sm text-foreground-muted">Private profile. Only you can view this page. You can make it public in your settings. Published article credits also make your profile public.</p>}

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
                {profile.contactEmails.length > 0 && (
                  <div>
                    <h2 className="font-semibold text-foreground-strong mb-1.5">Contact</h2>
                    <ul className="space-y-2">
                      {profile.contactEmails.map(email => (
                        <li key={email}>
                          <a href={`mailto:${encodeURIComponent(email).replace('%40', '@')}`} className="flex items-start gap-2 text-accent hover:underline underline-offset-4">
                            <Mail size={16} className="shrink-0 mt-0.5" aria-hidden="true" />
                            <span className="min-w-0 wrap-anywhere">{email}</span>
                          </a>
                        </li>
                      ))}
                    </ul>
                  </div>
                )}
              </div>
            )}
          </section>
          {canManageCredentials && <CredentialSettings userId={user.id} credentials={credentials} />}
        </div>

        {showContributions && <ProfileContributions key={user.id} userId={user.id} total={total} />}
      </div>
    </div>
  );
}
