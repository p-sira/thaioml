'use client';

import { useUser } from '@clerk/nextjs';
import { Flag, Pencil, Printer } from 'lucide-react';
import Link from 'next/link';
import { canEditEditorialMetadata, editorialActor } from '@/lib/editorial-access';
import ShareLink from './ShareLink';

type RevisionProps = { href: string; scope: Parameters<typeof canEditEditorialMetadata>[0] };
const toolbarAction = 'article-ui not-prose inline-flex items-center gap-1 rounded cursor-pointer text-sm text-foreground-muted hover:text-accent focus-visible:outline-2 focus-visible:outline-accent';
const detailAction = 'inline-flex items-center gap-2 rounded cursor-pointer hover:text-accent focus-visible:outline-2 focus-visible:outline-accent';

export function PrintArticle() {
  return <button type="button" className={toolbarAction} onClick={() => window.print()}><Printer size={14} aria-hidden="true" /> Print</button>;
}

function ReviseArticle({ href, scope }: RevisionProps) {
  const { isLoaded, user } = useUser();
  if (!isLoaded || !user || !canEditEditorialMetadata(scope, editorialActor(user.id, user.publicMetadata))) return null;

  return <Link href={href} prefetch={false} className={detailAction}><Pencil size={14} aria-hidden="true" /> Revise</Link>;
}

export default function ArticleTools({ title, path, citation, version, revision }: {
  title: string; path: string; citation: string; version?: number; revision?: RevisionProps;
}) {
  const subject = `Article error: ${title}`;
  const report = (url: string) => `mailto:info@thaioml.org?${new URLSearchParams({ subject, body: `Article: ${title}\n${version !== undefined ? `Version: ${version}\n` : ''}URL: ${url}\n\nPlease describe the error and, if possible, provide a supporting reference:\n` }).toString().replace(/\+/g, '%20')}`;
  return <div className="article-ui mt-3 flex flex-col items-start gap-2 border-t border-border pt-3">
    {revision && process.env.NEXT_PUBLIC_CLERK_ENABLED !== 'false' && <ReviseArticle {...revision} />}
    <ShareLink title={title} path={path} mode="citation" citation={citation} />
    <a className={detailAction} href={report(path)} onClick={event => {
      event.preventDefault();
      window.location.href = report(new URL(path, window.location.origin).href);
    }}><Flag size={14} aria-hidden="true" /> Report an error</a>
  </div>;
}
