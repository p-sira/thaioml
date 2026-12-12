import { clerkClient, currentUser, User } from '@clerk/nextjs/server';
import { notFound } from 'next/navigation';
import Link from 'next/link';
import { Archive, Building2, Mail, ExternalLink, Pencil } from 'lucide-react';
import { getArticleCredits } from '@/lib/article-credits';
import { getUserRoles } from '@/lib/auth';
import { source } from '@/lib/source';
import { canVerifyMedicalCredentials, readProfileCredentials, readPublicProfile } from '@/lib/user-profile';
import { buttonStyles } from '@/components/ui/Button';
import CredentialSettings from './CredentialSettings';
import ProfileBadges from './ProfileBadges';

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
  const isAdmin = getUserRoles(user).includes('admin');
  const viewer = await currentUser();
  const isOwner = viewer?.id === user.id;
  const canManageCredentials = viewer && !isOwner && canVerifyMedicalCredentials(getUserRoles(viewer));
  const hasDetails = profile.bio || profile.affiliations.length > 0 || profile.links.length > 0 || profile.contactEmail;
  
  // Use the compiled library metadata, which is also available on Workers.
  const hasCredit = (names: string[]) => names.some(name => name.toLowerCase() === user.username?.toLowerCase());
  const contributedArticles = source.getPages()
    .filter(page => page.url.startsWith('/articles/'))
    .flatMap(page => {
      const credits = getArticleCredits(page.data);
      const roles = [
        ['Author', credits.authors],
        ['Student reviewer', credits.student_reviewers],
        ['Reviewer', credits.reviewers],
        ['Editor', credits.editors],
      ] as const;
      const completed = roles.filter(([, names]) => hasCredit(names)).map(([role]) => role);
      return completed.length ? [{ url: page.url, title: page.data.title, roles: completed, type: page.data.type }] : [];
    });
  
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
                <h1 className="text-2xl sm:text-3xl font-bold text-foreground-strong tracking-tight wrap-break-word">{name}</h1>
                {user.username && <p className="text-sm text-foreground-muted mt-1 wrap-break-word">@{user.username}</p>}
              </div>
            </div>
            <ProfileBadges credentials={credentials} isAdmin={isAdmin} />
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

        <section aria-labelledby="contributions-heading" className="min-w-0 rounded-xl border border-border bg-background">
          <div className="flex items-center justify-between gap-3 px-5 sm:px-6 py-4 border-b border-border">
            <h2 id="contributions-heading" className="flex items-center gap-2 text-lg font-semibold text-foreground-strong">
              <Archive size={20} className="shrink-0 text-foreground-muted" aria-hidden="true" />
              Article contributions
            </h2>
            <span aria-label={`${contributedArticles.length} contributions`} className="shrink-0 rounded-full bg-surface px-2.5 py-0.5 text-sm font-medium tabular-nums text-foreground-muted">{contributedArticles.length}</span>
          </div>

          {contributedArticles.length === 0 ? (
            <div className="px-5 sm:px-6 py-10 text-center text-sm text-foreground-muted">
              No published article contributions yet.
            </div>
          ) : (
            <ul className="divide-y divide-border">
              {contributedArticles.map(article => (
                <li key={article.url}>
                  <Link href={article.url} className="group block px-5 sm:px-6 py-4 transition-colors hover:bg-surface focus-visible:outline-2 focus-visible:outline-accent focus-visible:-outline-offset-2">
                    <h3 className="font-semibold text-foreground-strong group-hover:text-accent wrap-break-word">{article.title}</h3>
                    <div className="mt-2 flex flex-wrap items-center gap-x-2 gap-y-1.5 text-xs">
                      {article.roles.map(role => (
                        <span key={role} className="rounded-md bg-surface border border-border px-2 py-0.5 font-medium text-foreground">{role}</span>
                      ))}
                      {article.type && <span className="text-foreground-muted capitalize">{article.type}</span>}
                    </div>
                  </Link>
                </li>
              ))}
            </ul>
          )}
        </section>
      </div>
    </div>
  );
}
