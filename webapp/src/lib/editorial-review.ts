import { calculatorError } from './calculator';
import { ArticleInputError, ArticleRevisionChangedError } from './article-input-error';
import { createHash } from 'node:crypto';
import { type ArticleDocument, parseArticleDocument, stringifyArticleDocument } from './article-document';
import { validateArticleSynonyms } from './article-synonyms';
import { normalizeArticleSnomedId, terminologyLinks } from './terminology';
import MarkdownIt from 'markdown-it';
import { z } from 'zod';
import { stripArticleTitle } from './article-title';
import { editorialFolderValues } from './editorial-folders';
import { editorialDivisions, editorialSectionDivisions } from './editorial-taxonomy';
import { canAccessEditorialMetadata, canEditEditorialMetadata, isEditorialRole, isUnrestrictedEditor, editorialAssignmentFields, editorialCreditFields, editorialUserId, name, names, type EditorialActor } from './editorial-access';
import { ARTICLE_STATUSES, articleReviewHistory, type ReviewRecord } from './editorial';
import { editorialWorkflow, transitionTargets, type EditorialTransition } from './editorial-workflow';
import { aiAssistanceDeclaration, isAiAssistance, normalizeAiAssistance } from './ai-assistance';
import { credentialsSchema, type ProfileCredentials } from './user-profile';
import { articleCommentMark, stripArticleCommentMarks, updateSavedCommentMarks } from './article-comment-markdown';
import { writeArticleComments } from './article-comment-source';

export type ReviewKind = 'student' | 'professional';
export interface ReviewRequest {
  kind: ReviewKind;
  reviewer: string;
  confirmed: true;
}

export type EditorialSaveRequest = ReviewRequest | EditorialTransition;
export type ArticleWriteRequest = EditorialSaveRequest | { commentsOnly: true };

const statuses = new Set<unknown>(ARTICLE_STATUSES.map(([status]) => status));
const pitchFields = ['content_type', 'title', 'abstract', 'snomed_id', 'synonyms', 'ai_assistance'] as const;
const derivedKeys = ['student_reviewers', 'reviewers', 'review_history', 'last_medical_review', 'reviewer_qualifications'];
const folderKeys = ['editorial_division', 'editorial_section'];
const nonContentKeys = new Set([...editorialAssignmentFields, ...editorialCreditFields, ...derivedKeys, ...folderKeys, 'review_status', 'comments', 'media_inventory', 'contributor_names', 'author_contribution']);
const aiDeclarationKeys = new Set(['ai_assistance', 'ai_assisted']);

function canonical(value: unknown): unknown {
  if (value instanceof Date) return value.toISOString();
  if (Array.isArray(value)) return value.map(canonical);
  if (value && typeof value === 'object') {
    return Object.fromEntries(Object.entries(value).sort(([a], [b]) => a < b ? -1 : a > b ? 1 : 0)
      .map(([key, val]) => [key, canonical(val)]));
  }
  return value;
}

const markdown = new MarkdownIt({ html: true });
const reviewSource = (body: string) => body.replace(/\r\n/g, '\n').replace(/^\n+|\n+$/g, '');

// Require both the raw teaching source and rendered text to remain unchanged
// apart from simple annotations. Literal tags in code or escaped markup are
// still visible in the rendered HTML and therefore cannot evade review.
function reviewBody(body: string) {
  const raw = reviewSource(body);
  return {
    source: stripArticleCommentMarks(raw),
    rendered: stripArticleCommentMarks(markdown.render(raw)),
  };
}

function fingerprint(body: string, data: Record<string, unknown>, authors: string[], includeLegacyDeclaration = false) {
  const content = Object.fromEntries(Object.entries(data).filter(([key]) => !nonContentKeys.has(key) && (includeLegacyDeclaration || !aiDeclarationKeys.has(key))));
  return createHash('sha256').update(JSON.stringify(canonical({
    body: reviewBody(body), content, authors: [...authors].sort(),
  }))).digest('hex');
}

export function articleRevisionFingerprint(body: string, data: Record<string, unknown>, authors = names(data.authors)) {
  const normalized = { ...data };
  normalizeArticleSnomedId(normalized);
  return fingerprint(stripArticleTitle(body, data.title), normalized, authors);
}

/** Match reviews recorded before Studio stored imported SNOMED IDs as strings. */
export function legacySnomedRevisionFingerprints(body: string, data: Record<string, unknown>, authors = names(data.authors)) {
  const raw = data.snomed_id;
  const numeric = typeof raw === 'string' ? Number(raw) : NaN;
  const legacy = raw == null ? null
    : typeof raw === 'number' ? raw
    : typeof raw === 'string' && Number.isSafeInteger(numeric) && numeric >= 0 && String(numeric) === raw ? numeric
    : undefined;
  if (legacy === undefined) return [];
  const metadata = { ...data, snomed_id: legacy };
  return [fingerprint(stripArticleTitle(body, data.title), metadata, authors), legacyArticleRevisionFingerprint(body, metadata, authors)];
}

/** Verify recorded hashes from before the redundant title was removed. */
export function legacyArticleRevisionFingerprint(body: string, data: Record<string, unknown>, authors = names(data.authors)) {
  const stripped = stripArticleTitle(body, data.title);
  if (stripped !== body) return fingerprint(body, data, authors);
  if (typeof data.title !== 'string' || !data.title || /[\r\n]/.test(data.title)) return undefined;
  return fingerprint(`# ${data.title}\n\n${body.replace(/^(?:\r?\n)+/, '')}`, data, authors);
}

/** Historical blobs may contain declarations that were once included in the hash. */
export function preDeclarationRevisionFingerprints(body: string, data: Record<string, unknown>, authors = names(data.authors)) {
  if (![...aiDeclarationKeys].some(key => Object.hasOwn(data, key))) return [];
  const stripped = stripArticleTitle(body, data.title);
  const hashes = [fingerprint(stripped, data, authors, true)];
  if (stripped !== body) hashes.push(fingerprint(body, data, authors, true));
  else if (typeof data.title === 'string' && data.title && !/[\r\n]/.test(data.title)) {
    hashes.push(fingerprint(`# ${data.title}\n\n${body.replace(/^(?:\r?\n)+/, '')}`, data, authors, true));
  }
  return hashes;
}

function same(a: unknown, b: unknown) {
  return JSON.stringify(canonical(a)) === JSON.stringify(canonical(b));
}

const commentAuthor = z.looseObject({ id: z.string(), name: z.string(), username: z.string() });
const commentEntry = z.looseObject({
  id: z.string(),
  author: commentAuthor,
  content: z.string().trim().min(1),
  createdAt: z.string(),
  updatedAt: z.string().optional(),
});
const commentThreads = z.array(commentEntry.extend({
  highlightedText: z.string().optional(),
  status: z.enum(['open', 'resolved']),
  resolvedBy: commentAuthor.nullish(),
  resolvedAt: z.string().nullish(),
  replies: z.array(commentEntry).default([]),
}));

function validateReviewComments(previous: unknown, proposed: unknown, userId: string, editor: boolean, canAnnotate: boolean) {
  const saved = commentThreads.safeParse(previous ?? []);
  const next = commentThreads.safeParse(proposed ?? []);
  if (!saved.success || !next.success) throw new ArticleInputError('Invalid review comments.');
  const oldThreads = new Map(saved.data.map(thread => [thread.id, thread]));
  const nextThreads = new Map(next.data.map(thread => [thread.id, thread]));
  const invalid = () => new ArticleInputError('You cannot change this review comment.', 403);
  if (nextThreads.size !== next.data.length) throw new ArticleInputError('Duplicate review comment.');
  for (const [id, old] of oldThreads) {
    if (!nextThreads.has(id) && !(canAnnotate && (editor || old.author.id === userId))) throw invalid();
  }
  for (const [id, thread] of nextThreads) {
    const old = oldThreads.get(id);
    if (!old) {
      if (!canAnnotate || thread.author.id !== userId) throw invalid();
    } else {
      const contentChanged = old.content !== thread.content || old.updatedAt !== thread.updatedAt;
      if (!same(old.author, thread.author) || old.createdAt !== thread.createdAt || old.highlightedText !== thread.highlightedText ||
        (contentChanged && !(canAnnotate && (editor || old.author.id === userId)))) throw invalid();
    }
    const resolutionChanged = thread.status !== (old?.status ?? 'open') ||
      !same(thread.resolvedBy ?? null, old?.resolvedBy ?? null) ||
      !same(thread.resolvedAt ?? null, old?.resolvedAt ?? null);
    if (resolutionChanged && (!canAnnotate || (thread.status === 'resolved' && thread.resolvedBy?.id !== userId))) throw invalid();

    const oldReplies = new Map(old?.replies.map(reply => [reply.id, reply]));
    const nextReplies = new Map(thread.replies.map(reply => [reply.id, reply]));
    if (nextReplies.size !== thread.replies.length) throw new ArticleInputError('Duplicate review reply.');
    for (const [replyId, prior] of oldReplies) {
      if (!nextReplies.has(replyId) && !(editor || prior.author.id === userId)) throw invalid();
    }
    for (const [replyId, reply] of nextReplies) {
      const prior = oldReplies.get(replyId);
      if (prior ? !same(prior.author, reply.author) || (!same(prior, reply) && !editor && prior.author.id !== userId)
        : reply.author.id !== userId) throw invalid();
    }
  }
  return next.data;
}

export function prepareArticleComments(source: string, previous: ArticleDocument, payload: string, actor: EditorialActor) {
  const editor = canEditEditorialMetadata(previous.data, actor);
  const { canReply, canAnnotate } = editorialWorkflow(previous.data, actor, { editor });
  if (!canAccessEditorialMetadata(previous.data, actor) || !canReply) {
    throw new ArticleInputError('Comments are read-only at this stage.', 403);
  }
  let input: unknown;
  try { input = JSON.parse(payload); } catch { throw new ArticleInputError('Invalid review comments.'); }
  const parsed = z.strictObject({ comments: z.array(z.unknown()), body: z.string().optional() }).safeParse(input);
  const prior = commentThreads.safeParse(previous.data.comments ?? []);
  if (!parsed.success || !prior.success) throw new ArticleInputError('Invalid review comments.');
  const { comments: rawComments } = parsed.data;
  const comments = validateReviewComments(prior.data, rawComments, actor.userId, editor, canAnnotate);
  const expected = updateSavedCommentMarks(previous.content, prior.data, comments);
  const body = parsed.data.body ?? expected;
  const previousIds = new Set(prior.data.map(thread => thread.id));
  const newThreads = new Map(comments.filter(thread => !previousIds.has(thread.id)).map(thread => [thread.id, thread.status]));
  const anchored = new Set<string>();
  const withOnlyExistingMarks = body.replace(articleCommentMark, (mark, opening: string, id: string, text: string) => {
    if (!newThreads.has(id)) return mark;
    if (!text || opening.includes(' data-resolved=') !== (newThreads.get(id) === 'resolved')) return mark;
    anchored.add(id);
    return text;
  });
  if (anchored.size !== newThreads.size || withOnlyExistingMarks !== expected
      || (body !== previous.content && !same(reviewBody(body), reviewBody(previous.content)))) {
    throw new ArticleInputError('Select a passage in the saved article before posting a comment.');
  }
  if (body === previous.content && same(prior.data, comments)) return source;
  const canonical = writeArticleComments(source, previous.content, body, rawComments);
  if (!same(parseArticleDocument(canonical), { content: body, data: { ...previous.data, comments: rawComments } })) {
    throw new ArticleInputError('Studio could not update the comments without changing the article.');
  }
  return canonical;
}

export function assertArticlePath(path: string, folder: 'editorial' | 'articles' = 'editorial') {
  if (typeof path !== 'string' || !path.endsWith('.md') || !new RegExp('^' + folder + '/[A-Za-z0-9][A-Za-z0-9_-]*\\.md$').test(path)) {
    throw new ArticleInputError('Invalid article path.');
  }
}

export function assertExpectedRevision(actual: string | null, expected: string | null | undefined) {
  if (actual !== expected) throw new ArticleRevisionChangedError();
}

export function draftFromPublished(content: string) {
  const { data, content: body } = parseArticleDocument(content);
  return stringifyArticleDocument(body, { ...data, review_status: 'drafting' });
}

export function canAccessEditorialDocument(content: string, actor: EditorialActor, editorOnly = false) {
  if (isUnrestrictedEditor(actor.roles)) return true;
  const data = parseArticleDocument(content).data;
  return editorOnly ? canEditEditorialMetadata(data, actor) : canAccessEditorialMetadata(data, actor);
}

/** All completed review credits are derived on the server from trusted history.
 * The caller supplies a role lookup for the selected reviewer (including proxies).
 */
export async function prepareEditorialDocument({
  previous: old, proposed, actor, request, publishing = false, overridePublication = false, fromPublished = false, contributorAccount,
  now = new Date(), reviewSourceCommit,
}: {
  previous: ArticleDocument | null;
  proposed: ArticleDocument;
  actor: EditorialActor;
  request?: EditorialSaveRequest;
  publishing?: boolean;
  overridePublication?: boolean;
  fromPublished?: boolean;
  contributorAccount: (userId: string) => Promise<{ roles: string[]; credentials?: ProfileCredentials }>;
  now?: Date;
  reviewSourceCommit?: string;
}): Promise<ArticleDocument> {
  if (!actor.userId || !actor.roles.some(isEditorialRole)) throw new ArticleInputError('Forbidden');
  const before = old?.data ?? {};
  const { content: body } = proposed;
  const data = { ...proposed.data };
  if (!same(data.author_contribution, before.author_contribution)) {
    throw new ArticleInputError('Set the author contribution weight when publishing.', 403);
  }
  normalizeArticleSnomedId(data);
  if (data.snomed_id !== undefined && typeof data.snomed_id !== 'string') {
    throw new ArticleInputError('Enter the SNOMED CT concept ID as a quoted string of digits.');
  }
  if (data.ai_assistance !== undefined && !isAiAssistance(data.ai_assistance)
    && !same(data.ai_assistance, before.ai_assistance)) throw new ArticleInputError('Choose a valid AI declaration.');
  if (data.ai_assisted !== undefined && !same(data.ai_assisted, before.ai_assisted)) throw new ArticleInputError('Choose a valid AI declaration.');
  if (!validateArticleSynonyms(data.synonyms)) throw new ArticleInputError('Synonyms must be a list of nonempty strings.');
  terminologyLinks(data.snomed_links);
  const editor = canEditEditorialMetadata(old ? before : data, actor);
  if (!editor && canEditEditorialMetadata(data, actor)) {
    throw new ArticleInputError('You cannot use a label change to gain editorial access to this article.');
  }
  const author = actor.roles.includes('author');
  const oldStatus = before.review_status || 'pitch';
  if (request !== undefined && (!request || typeof request !== 'object')) throw new ArticleInputError('Invalid workflow action.');
  const transition = request && 'action' in request ? request : undefined;
  const review = request && 'kind' in request ? request : undefined;
  const workflow = editorialWorkflow(old ? before : data, actor, { editor, saved: Boolean(old), fromPublished });
  if (old && !canAccessEditorialMetadata(before, actor)) throw new ArticleInputError('You are not assigned to this article.', 403);
  if (request && !transition && !review) throw new ArticleInputError('Invalid workflow action.');
  if (!old && (!editor && !author || publishing || request)) throw new ArticleInputError('Save a pitch before changing its stage.');
  const overrideStage = transition?.action === 'override' || overridePublication === true;
  if (overrideStage && !workflow.override) throw new ArticleInputError('Only an administrator or editor-in-chief may override the stage of an assigned article.', 403);
  if (fromPublished && transition?.action !== 'start_revision') throw new ArticleInputError('Start a private revision before updating a published article.');
  if (publishing && (request || !overrideStage && !workflow.publish)) throw new ArticleInputError('Publish only a saved approved revision.');
  if (!publishing && (data.review_status || 'pitch') !== oldStatus) throw new ArticleInputError('Use a workflow action to change the article stage.');
  if (transition && transition.action !== 'override' &&
    (!Object.hasOwn(transitionTargets, transition.action) || !workflow.transitions[transition.action])) {
    throw new ArticleInputError('This workflow action is unavailable for your assignment or the saved stage.', 403);
  }
  let status = publishing ? 'published' : transition?.action === 'override' ? transition.status
    : transition ? transitionTargets[transition.action] : oldStatus;
  if ((publishing || transition) && !statuses.has(status)) throw new ArticleInputError('Invalid review status.');
  if (!publishing && status === 'published' && status !== oldStatus) throw new ArticleInputError('Use the publication workflow to publish.');

  const invalidCalculator = calculatorError(data, ['in_review', 'approved', 'published'].includes(status));
  if (invalidCalculator) throw new ArticleInputError(invalidCalculator);

  for (const key of editorialAssignmentFields) {
    const normalize = key === 'active_author' || key === 'assigned_editor' ? name : names;
    const next = normalize(data[key]);
    const prior = normalize(before[key]);
    if (!editor && !same(next, prior) && !(key === 'active_author' && !old && next === actor.userId)) {
      throw new ArticleInputError('Only editors may change article assignments.');
    }
    data[key] = next;
  }
  if (!old && data.active_author !== actor.userId) throw new ArticleInputError('Start a pitch as its proposer.');
  if (transition?.action === 'start_revision' || transition?.action === 'accept') {
    const activeAuthor = String(data.active_author);
    const roles = activeAuthor === actor.userId ? actor.roles : activeAuthor ? (await contributorAccount(activeAuthor)).roles : [];
    if (!roles.includes('author')) throw new ArticleInputError('Assign an account with the author role first.');
  }
  // Folder placement is editorial organization, not a medical review of the
  // article. Only responsible authors and editors can change it.
  for (const key of folderKeys) {
    if (same(data[key], before[key])) continue;
    if (!editor && !(workflow.editDraft || workflow.editPitch)) {
      throw new ArticleInputError('Only the active author or an editor may change virtual folders.');
    }
    const value = data[key];
    if (value != null && typeof value !== 'string'
      && (!Array.isArray(value) || value.some(item => typeof item !== 'string'))) {
      throw new ArticleInputError('Virtual folders must contain text labels.');
    }
    const prior = editorialFolderValues(before[key]);
    const labels = editorialFolderValues(value);
    const allowed = key === 'editorial_division' ? editorialDivisions : editorialSectionDivisions;
    if (labels.some(label => !prior.includes(label) && !allowed.has(label))) {
      throw new ArticleInputError('Choose editorial divisions and sections from the predefined list.');
    }
    data[key] = labels;
  }

  const divisions = editorialFolderValues(data.editorial_division).map(label => label.toLowerCase());
  const priorDivisions = editorialFolderValues(before.editorial_division).map(label => label.toLowerCase());
  const priorSections = editorialFolderValues(before.editorial_section);
  for (const section of editorialFolderValues(data.editorial_section)) {
    const division = editorialSectionDivisions.get(section)?.toLowerCase();
    if (division && !divisions.includes(division) && (priorDivisions.includes(division) || !priorSections.includes(section))) {
      throw new ArticleInputError(`Select the division for ${section}.`);
    }
  }

  for (const key of editorialCreditFields) {
    const prior = names(before[key]);
    const next = names(data[key]);
    if (!editor && !same(prior, next)) throw new ArticleInputError('Only editors may change contribution credits.');
    if (key === 'authors' && !workflow.creditAuthors && next.some(id => !prior.includes(id))) {
      throw new ArticleInputError('Return the article to Drafting before adding author credit.');
    }
    // Contributions survive changes of assignment; review credits are separate.
    data[key] = [...new Set([...prior, ...next])];
  }
  const authors = names(data.authors);
  // Check new reviewer assignments when they are made. Legacy assignments can
  // remain until an editor updates them, but cannot establish review credit.
  for (const [key, role] of [['assigned_student_reviewers', 'student_reviewer'], ['assigned_reviewers', 'reviewer']] as const) {
    const prior = names(before[key]);
    const assigned = names(data[key]);
    for (const userId of assigned.filter(id => !prior.includes(id))) {
      if (authors.includes(userId) || data.active_author === userId) {
        throw new ArticleInputError('Authors cannot be assigned to review their own article.');
      }
      const roles = userId === actor.userId ? actor.roles : (await contributorAccount(userId)).roles;
      if (!roles.includes(role)) throw new ArticleInputError(`${userId} does not have the required review role.`);
    }
    // A reviewer who subsequently becomes an author is no longer assigned
    // to review the article; the historical confirmation remains recorded.
    data[key] = assigned.filter(id => !authors.includes(id) && data.active_author !== id);
  }
  const studentAssignments = names(data.assigned_student_reviewers);
  const professionalAssignments = names(data.assigned_reviewers);
  // Rendering both revisions is expensive. Ordinary drafts without review
  // history only need it when a permission or workflow check asks for it.
  let revision: string | undefined;
  let changed: boolean | undefined;
  const currentRevision = () => revision ??= articleRevisionFingerprint(body, data, authors);
  const revisionChanged = () => changed ??= !old || articleRevisionFingerprint(old.content, before) !== currentRevision();
  if (!old) {
    const hasBody = !['', 'Begin writing your article here...'].includes(reviewSource(body));
    const hasContentMetadata = Object.keys(data).some(key => !nonContentKeys.has(key)
      && !aiDeclarationKeys.has(key) && !pitchFields.some(field => field === key)
      && !(key === 'references' && same(data[key], []))
      && !(key === 'snomed_links' && same(data[key], {})));
    if (hasBody || hasContentMetadata) throw new ArticleInputError('Create the pitch before adding article content.');
  }
  const declarationChanged = aiAssistanceDeclaration(data) !== aiAssistanceDeclaration(before);
  const normalizedDeclaration = normalizeAiAssistance(data);
  delete data.ai_assisted;
  Object.assign(data, normalizedDeclaration);
  const metadataChanged = (keys: readonly string[]) => keys.some(key => !same(before[key], data[key]));
  const bodyLocked = !workflow.editDraft || overrideStage || publishing;
  const savedBody = old && bodyLocked ? stripArticleTitle(old.content, before.title) : null;
  const proposedBody = savedBody === null ? body : stripArticleTitle(body, data.title);
  const bodyChanged = savedBody !== null && reviewSource(savedBody) !== reviewSource(proposedBody);
  const commentChanged = !same(before.comments ?? [], data.comments ?? []);
  if (!workflow.canReply && commentChanged) throw new ArticleInputError('Comments are read-only at this stage.', 403);
  const annotationLocked = !workflow.canAnnotate || overrideStage || publishing || Boolean(review);
  if (bodyChanged && annotationLocked &&
    !same([...(savedBody ?? '').matchAll(articleCommentMark)].map(match => match[0]),
      [...body.matchAll(articleCommentMark)].map(match => match[0]))) {
    throw new ArticleInputError('Comment anchors are read-only at this stage.', 403);
  }
  if (workflow.status === 'in_review' && commentChanged) {
    validateReviewComments(before.comments, data.comments, actor.userId, editor, workflow.canAnnotate);
  }
  if (old && bodyLocked) {
    const comparison = { ...data };
    if (workflow.editPitch && !overrideStage) {
      for (const key of pitchFields) {
        if (Object.hasOwn(before, key)) comparison[key] = before[key];
        else delete comparison[key];
      }
    }
    // Pitch details and safe comment marks are independent of the teaching text.
    const comparableKeys = [...new Set([...Object.keys(before), ...Object.keys(comparison)])]
      .filter(key => !nonContentKeys.has(key) && !aiDeclarationKeys.has(key));
    const contentMetadataChanged = comparableKeys.some(key => key !== 'snomed_id' && !same(before[key], comparison[key]))
      || String(before.snomed_id ?? '') !== String(comparison.snomed_id ?? '');
    if ((declarationChanged && (!workflow.editPitch || overrideStage)) || contentMetadataChanged ||
      (savedBody !== null && bodyChanged && !same(reviewBody(savedBody), reviewBody(proposedBody)))) {
      throw new ArticleInputError('Article content is read-only at this stage. Only the active author may edit in Drafting.', 403);
    }
  }
  if (review && (authors.includes(review.reviewer) || data.active_author === review.reviewer)) {
    throw new ArticleInputError('Authors cannot review their own article.');
  }
  if (overrideStage || publishing || review || transition?.action === 'approve' || transition?.action === 'request_changes') {
    const assignmentChanged = editorialAssignmentFields.some(key => {
      const normalize = key === 'active_author' || key === 'assigned_editor' ? name : names;
      return !same(normalize(before[key]), normalize(data[key]));
    });
    if (assignmentChanged || metadataChanged(folderKeys) || (commentChanged && transition?.action !== 'request_changes') ||
      editorialCreditFields.some(key => !same(names(before[key]), names(data[key])))) {
      throw new ArticleInputError('Save changes before applying this workflow action.');
    }
  }

  // Never trust client-supplied review history, dates or reviewer credits.
  const records = articleReviewHistory(before.review_history);
  let legacyRevisions: (string | undefined)[] | undefined;
  const matchesCurrentReview = (record: ReviewRecord) => {
    if (record.revision === currentRevision()) return true;
    legacyRevisions ??= [legacyArticleRevisionFingerprint(body, data, authors), ...legacySnomedRevisionFingerprints(body, data, authors)];
    return legacyRevisions.includes(record.revision);
  };
  if (review) {
    if (!old || revisionChanged() || !workflow.recordReview || status !== oldStatus || publishing) {
      throw new ArticleInputError('Save the article in review before recording a review of that revision.');
    }
    if (review.confirmed !== true || !['student', 'professional'].includes(review.kind)
      || typeof review.reviewer !== 'string' || !editorialUserId.test(review.reviewer)) {
      throw new ArticleInputError('An explicit review confirmation is required.');
    }
    const reviewer = review.reviewer;
    if (reviewer !== actor.userId) {
      if (review.kind === 'student') throw new ArticleInputError('Student reviewers must confirm their own reviews.', 403);
      if (!editor) throw new ArticleInputError('Only an editor may record a proxy review.', 403);
    }
    const assigned = review.kind === 'student' ? studentAssignments : professionalAssignments;
    const priorAssigned = names(before[review.kind === 'student' ? 'assigned_student_reviewers' : 'assigned_reviewers']);
    if (!assigned.includes(reviewer) || !priorAssigned.includes(reviewer)) throw new ArticleInputError('The reviewer must be assigned before recording review.');
    const role = review.kind === 'student' ? 'student_reviewer' : 'reviewer';
    const account = review.kind === 'professional' || reviewer !== actor.userId
      ? await contributorAccount(reviewer)
      : { roles: actor.roles };
    const roles = reviewer === actor.userId ? actor.roles : account.roles;
    if (!roles.includes(role)) throw new ArticleInputError('The reviewer does not have the required review role.');
    const current = currentRevision();
    if (!records.some(record => record.kind === review.kind && record.reviewer === reviewer && matchesCurrentReview(record))) {
      const record: ReviewRecord = { reviewer, kind: review.kind, revision: current, reviewed_at: now.toISOString(), recorded_by: actor.userId };
      if (review.kind === 'professional' && account.credentials) record.qualifications = account.credentials;
      if (reviewSourceCommit && /^[a-f0-9]{40}$/.test(reviewSourceCommit)) record.source_commit = reviewSourceCommit;
      records.push(record);
    }
    status = 'approved';
  }

  const currentReviews = records.filter(record => matchesCurrentReview(record)
    && !authors.includes(record.reviewer) && data.active_author !== record.reviewer);
  const formal = currentReviews.filter(record => record.kind === 'professional');
  if (review || publishing || transition && ['in_review', 'approved'].includes(String(status))) {
    if ((!overrideStage || review) && !authors.includes(String(data.active_author))) {
      throw new ArticleInputError('Credit the responsible active author before submitting for review.');
    }
    if ((publishing || status !== oldStatus) && aiAssistanceDeclaration(data) === 'unknown') {
      throw new ArticleInputError('Complete the AI declaration before submitting for review or publication.');
    }
  }

  data.review_status = status;
  data.review_history = records;
  data.student_reviewers = [...new Set(currentReviews.filter(record => record.kind === 'student').map(record => record.reviewer))];
  data.reviewers = [...new Set(formal.map(record => record.reviewer))];
  const qualifications = Object.fromEntries(formal.flatMap(record => {
    const snapshot = credentialsSchema.safeParse(record.qualifications);
    return snapshot.success ? [[record.reviewer, snapshot.data] as const] : [];
  }));
  if (Object.keys(qualifications).length) data.reviewer_qualifications = qualifications;
  else delete data.reviewer_qualifications;
  if (formal.length) data.last_medical_review = formal.map(record => record.reviewed_at).sort().at(-1)!.slice(0, 10);
  else delete data.last_medical_review;
  return { content: body, data };
}
