import Link from 'next/link';
import { Fragment, useId, type ReactNode } from 'react';
import { ChevronDown } from 'lucide-react';
import { reviewQualificationLabel } from '@/lib/user-profile';
import { getArticleCredits } from '@/lib/article-credits';
import { aiAssistanceDeclaration, aiAssistanceDisclosure } from '@/lib/ai-assistance';
import type { ArticlePublication } from '@/lib/article-publication';
import { articleConceptId } from '@/lib/terminology';

type ArticleDetailsMetadata = Parameters<typeof getArticleCredits>[0] & { snomed_id?: string; id?: string | number };

export default function ArticleCredits({ metadata, publication, compact = false, children, actions }: { metadata: ArticleDetailsMetadata; publication?: ArticlePublication; compact?: boolean; children?: ReactNode; actions?: ReactNode }) {
  const popoverId = useId();
  const credits = getArticleCredits(metadata);
  const snomedId = compact ? articleConceptId(metadata) : undefined;
  const groups = [
    ['Authors', credits.authors],
    ['Student reviewers', credits.student_reviewers],
    ['Reviewers', credits.reviewers],
    ['Editors', credits.editors],
  ] as const;

  const disclosure = aiAssistanceDisclosure(aiAssistanceDeclaration({ ai_assistance: metadata.ai_assistance, ai_assisted: metadata.ai_assisted }), credits.authors.length > 0);
  const hasDetails = Boolean(snomedId || metadata.ai_assistance !== undefined || metadata.ai_assisted !== undefined || publication || groups.some(([, names]) => names.length));
  if (!hasDetails && (!compact || (!children && !actions))) return null;

  const details = (
      <dl className="space-y-1 wrap-anywhere">
        {groups.filter(([, names]) => names.length > 0).map(([label, names]) => (
          <div key={label}>
            <dt className="inline font-medium text-foreground">{label}: </dt>
            <dd className="inline">
              {names.map((id, index) => {
                const qualification = label === 'Reviewers'
                  ? reviewQualificationLabel(metadata.reviewer_qualifications?.[id])
                  : undefined;
                return (
                  <Fragment key={id}>
                    {index > 0 && ', '}
                    <Link href={`/user/${encodeURIComponent(id)}`} prefetch={false} className="underline underline-offset-2 hover:text-accent">
                      {metadata.contributor_names?.[id] || 'Contributor'}
                    </Link>
                    {qualification && <span> ({qualification})</span>}
                  </Fragment>
                );
              })}
            </dd>
          </div>
        ))}
        {snomedId && (
          <div>
            <dt className="inline font-medium text-foreground">SNOMED CT ID: </dt>
            <dd className="inline">{snomedId}</dd>
          </div>
        )}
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
        <div>
          <dt className="inline font-medium text-foreground">AI assistance: </dt>
          <dd className="inline">{disclosure}</dd>
        </div>
      </dl>
  );

  if (compact) {
    return (
      <div className="article-ui not-prose -mt-3 mb-5 flex flex-wrap items-center gap-x-3 gap-y-1 text-sm text-foreground-muted">
        {publication && <span>Version {publication.version} · Updated <time dateTime={publication.last_modified}>{new Intl.DateTimeFormat('en-US', { dateStyle: 'medium', timeZone: 'UTC' }).format(new Date(publication.last_modified))}</time></span>}
        {(hasDetails || actions) && <>
          <button type="button" popoverTarget={popoverId} className="inline-flex items-center gap-1 rounded cursor-pointer hover:text-accent focus-visible:outline-2 focus-visible:outline-accent">
            Article details <ChevronDown aria-hidden="true" size={14} />
          </button>
          <div id={popoverId} popover="auto" role="region" aria-label="Article details" className="article-details-popover rounded-lg border border-border bg-surface p-4 text-sm text-foreground-muted shadow-lg">
            <p className="mb-3 font-semibold text-foreground">Article details</p>
            {details}
            {actions}
          </div>
        </>}
        {children}
        {publication?.version === 0 && (
          <p className="basis-full rounded-md border border-border bg-surface px-3 py-2 text-foreground">{disclosure}</p>
        )}
      </div>
    );
  }

  return (
    <footer aria-label="Article credits" className="mt-10 border-t border-border pt-5 text-sm text-foreground-muted">
      {details}
    </footer>
  );
}
