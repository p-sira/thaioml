import { canEditEditorialMetadata, canOverrideEditorialStage, type EditorialActor } from './editorial-access';
import { ARTICLE_STATUSES, contributorIds } from './editorial';

export type ArticleStatus = (typeof ARTICLE_STATUSES)[number][0];
export type TransitionAction = 'accept' | 'start_drafting' | 'submit' | 'request_changes' | 'approve' | 'start_revision';

export type EditorialTransition =
  | { action: TransitionAction }
  | { action: 'override'; status: ArticleStatus };

export const transitionTargets = {
  accept: 'accepted',
  start_drafting: 'drafting',
  submit: 'in_review',
  request_changes: 'drafting',
  approve: 'approved',
  start_revision: 'drafting',
} as const satisfies Record<TransitionAction, ArticleStatus>;

export function editorialWorkflow(
  data: Record<string, unknown>,
  actor: EditorialActor,
  { editor = canEditEditorialMetadata(data, actor), saved = true, fromPublished = false } = {},
) {
  const status = fromPublished ? 'published' : data.review_status || 'pitch';
  const activeAuthor = contributorIds(data.active_author)[0];
  const active = actor.roles.includes('author') && activeAuthor === actor.userId;
  const authors = contributorIds(data.authors);
  const reviewer = actor.userId !== activeAuthor && !authors.includes(actor.userId) && (
    (actor.roles.includes('student_reviewer') && contributorIds(data.assigned_student_reviewers).includes(actor.userId)) ||
    (actor.roles.includes('reviewer') && contributorIds(data.assigned_reviewers).includes(actor.userId))
  );
  const drafting = status === 'drafting' && active;
  const inReview = status === 'in_review';
  const approved = status === 'approved';
  const canAnnotate = drafting || (editor && status === 'drafting') || (inReview && (reviewer || editor));
  return {
    status,
    editPitch: status === 'pitch' && activeAuthor === actor.userId && (active || editor),
    editDraft: drafting,
    canAnnotate,
    canReply: canAnnotate || (inReview && active),
    manageAssignments: editor,
    creditAuthors: editor && ['pitch', 'accepted', 'drafting'].includes(String(status)),
    recordReview: saved && (editor || reviewer) && (inReview || approved),
    publish: saved && editor && approved,
    override: saved && editor && canOverrideEditorialStage(actor.roles) && Boolean(activeAuthor) && status !== 'published',
    transitions: {
      accept: saved && editor && status === 'pitch',
      start_drafting: saved && active && status === 'accepted',
      submit: drafting,
      request_changes: saved && ((inReview && (reviewer || editor)) || (approved && editor)),
      approve: saved && editor && inReview,
      start_revision: fromPublished && editor,
    } satisfies Record<TransitionAction, boolean>,
  };
}
