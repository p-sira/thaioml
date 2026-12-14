'use client';

import { Flag, Printer } from 'lucide-react';
import ShareLink from './ShareLink';

export function PrintArticle() {
  return <button type="button" className="article-ui not-prose inline-flex items-center gap-1 rounded cursor-pointer text-sm text-foreground-muted hover:text-accent focus-visible:outline-2 focus-visible:outline-accent" onClick={() => window.print()}><Printer size={14} aria-hidden="true" /> Print</button>;
}

export default function ArticleTools({ title, path, citation, version }: { title: string; path: string; citation: string; version?: number }) {
  const subject = `Article error: ${title}`;
  const report = (url: string) => `mailto:info@thaioml.org?${new URLSearchParams({ subject, body: `Article: ${title}\n${version ? `Version: ${version}\n` : ''}URL: ${url}\n\nPlease describe the error and, if possible, provide a supporting reference:\n` }).toString().replace(/\+/g, '%20')}`;
  const actionClass = 'inline-flex items-center gap-2 rounded cursor-pointer hover:text-accent focus-visible:outline-2 focus-visible:outline-accent';
  return <div className="article-ui mt-3 flex flex-col items-start gap-2 border-t border-border pt-3">
    <ShareLink title={title} path={path} mode="citation" citation={citation} />
    <a className={actionClass} href={report(path)} onClick={event => {
      event.preventDefault();
      window.location.href = report(new URL(path, window.location.origin).href);
    }}><Flag size={14} aria-hidden="true" /> Report an error</a>
  </div>;
}
