import Link from 'next/link';
import { Fragment } from 'react';
import { getArticleCredits } from '@/lib/article-credits';
import type { ArticlePublication } from '@/lib/article-publication';

export default function ArticleCredits({ metadata, publication }: { metadata: Parameters<typeof getArticleCredits>[0]; publication?: ArticlePublication }) {
  const credits = getArticleCredits(metadata);
  const groups = [
    ['Authors', credits.authors],
    ['Student reviewers', credits.student_reviewers],
    ['Reviewers', credits.reviewers],
    ['Editors', credits.editors],
  ] as const;

  if (!publication && !groups.some(([, names]) => names.length)) return null;

  return (
    <footer aria-label="Article credits" className="mt-10 border-t border-border pt-5 text-sm text-foreground-muted">
      <dl className="space-y-1">
        {groups.filter(([, names]) => names.length > 0).map(([label, names]) => (
          <div key={label}>
            <dt className="inline font-medium text-foreground">{label}: </dt>
            <dd className="inline">
              {names.map((id, index) => (
                <Fragment key={id}>
                  {index > 0 && ', '}
                  <Link href={`/user/${encodeURIComponent(id)}`} prefetch={false} className="underline underline-offset-2 hover:text-accent">
                    {metadata.contributor_names?.[id] || 'Contributor'}
                  </Link>
                </Fragment>
              ))}
            </dd>
          </div>
        ))}
        {publication && (
          <>
            <div><dt className="inline font-medium text-foreground">Version: </dt><dd className="inline">{publication.version}</dd></div>
            <div><dt className="inline font-medium text-foreground">First published: </dt><dd className="inline"><time dateTime={publication.first_published}>{publication.first_published}</time></dd></div>
            <div><dt className="inline font-medium text-foreground">Last modified: </dt><dd className="inline"><time dateTime={publication.last_modified}>{publication.last_modified}</time></dd></div>
          </>
        )}
        {credits.last_medical_review && (
          <div>
            <dt className="inline font-medium text-foreground">Last medical review: </dt>
            <dd className="inline"><time dateTime={credits.last_medical_review}>{credits.last_medical_review}</time></dd>
          </div>
        )}
      </dl>
    </footer>
  );
}
