import Link from 'next/link';
import { Fragment } from 'react';
import { getArticleCredits } from '@/lib/article-credits';

export default function ArticleCredits({ metadata }: { metadata: Parameters<typeof getArticleCredits>[0] }) {
  const credits = getArticleCredits(metadata);
  const groups = [
    ['Authors', credits.authors],
    ['Student reviewers', credits.student_reviewers],
    ['Reviewers', credits.reviewers],
    ['Editors', credits.editors],
  ] as const;

  if (!groups.some(([, names]) => names.length)) return null;

  return (
    <footer aria-label="Article credits" className="mt-10 border-t border-border pt-5 text-sm text-foreground-muted">
      <dl className="space-y-1">
        {groups.filter(([, names]) => names.length > 0).map(([label, names]) => (
          <div key={label}>
            <dt className="inline font-medium text-foreground">{label}: </dt>
            <dd className="inline">
              {names.map((username, index) => (
                <Fragment key={username}>
                  {index > 0 && ', '}
                  <Link href={`/user/${encodeURIComponent(username)}`} prefetch={false} className="underline underline-offset-2 hover:text-accent">
                    @{username}
                  </Link>
                </Fragment>
              ))}
            </dd>
          </div>
        ))}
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
