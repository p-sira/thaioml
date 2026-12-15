import { ArticleInputError } from './article-input-error';
import { createHash } from 'node:crypto';
import { type ArticleDocument, parseArticleDocument, stringifyArticleDocument } from './article-document';
import { validateArticleSynonyms } from './article-synonyms';
import { normalizeArticleSnomedId, terminologyLinks } from './terminology';
import MarkdownIt from 'markdown-it';
import { stripArticleTitle } from './article-title';
import { editorialFolderValues } from './editorial-folders';
import { editorialDivisions, editorialSectionDivisions } from './editorial-taxonomy';
import { canAccessEditorialMetadata, canEditEditorialMetadata, canOverrideEditorialStage, isEditorialRole, isUnrestrictedEditor, editorialUserId, name, names, type EditorialActor } from './editorial-access';
import { articleReviewHistory, type ReviewRecord } from './editorial';
import { aiAssistanceDeclaration, isAiAssistance, normalizeAiAssistance } from './ai-assistance';

export type ReviewKind = 'student' | 'professional';
export interface ReviewRequest {
  kind: ReviewKind;
  reviewer: string;
  confirmed: true;
}

const statuses = ['pitch', 'accepted', 'drafting', 'in_review', 'approved', 'published'];
const assignmentKeys = ['active_author', 'assigned_editor', 'assigned_student_reviewers', 'assigned_reviewers'];
const creditKeys = ['authors', 'editors'];
const derivedKeys = ['student_reviewers', 'reviewers', 'review_history', 'last_medical_review'];
const folderKeys = ['editorial_division', 'editorial_section'];
const nonContentKeys = new Set([...assignmentKeys, ...creditKeys, ...derivedKeys, ...folderKeys, 'review_status', 'comments', 'media_inventory', 'contributor_names']);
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
const annotation = /<mark data-comment-id="comment_[A-Za-z0-9_]+"(?: data-resolved="true")?>([^<\n]*)<\/mark>/g;

// Require both the raw teaching source and rendered text to remain unchanged
// apart from simple annotations. Literal tags in code or escaped markup are
// still visible in the rendered HTML and therefore cannot evade review.
function reviewBody(body: string) {
  const raw = body.replace(/\r\n/g, '\n').replace(/^\n+|\n+$/g, '');
  return {
    source: raw.replace(annotation, '$1'),
    rendered: markdown.render(raw).replace(annotation, '$1'),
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

export function assertArticlePath(path: string, folder: 'editorial' | 'articles' = 'editorial') {
  if (typeof path !== 'string' || !path.endsWith('.md') || !new RegExp('^' + folder + '/[A-Za-z0-9][A-Za-z0-9_-]*\\.md$').test(path)) {
    throw new ArticleInputError('Invalid article path.');
  }
}

export function assertExpectedRevision(actual: string | null, expected: string | null | undefined) {
  if (actual !== expected) throw new ArticleInputError('The article on GitHub changed. Copy any unsaved edits if browser storage is unavailable. Reload the article to restore your browser draft or manually apply your edits to the latest revision.');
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
  previous: old, proposed, actor, request, publishing = false, reviewerRoles,
  now = new Date(), reviewSourceCommit,
}: {
  previous: ArticleDocument | null;
  proposed: ArticleDocument;
  actor: EditorialActor;
  request?: ReviewRequest;
  publishing?: boolean;
  reviewerRoles: (userId: string) => Promise<string[]>;
  now?: Date;
  reviewSourceCommit?: string;
}): Promise<ArticleDocument> {
  if (!actor.userId || !actor.roles.some(isEditorialRole)) throw new ArticleInputError('Forbidden');
  const before = old?.data ?? {};
  const { content: body } = proposed;
  const data = { ...proposed.data };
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
  let status = data.review_status || 'pitch';
  if (!statuses.includes(status)) throw new ArticleInputError('Invalid review status.');
  if (!old && !editor && (!author || status !== 'pitch')) throw new ArticleInputError('Only authors may create a pitch.');

  for (const key of assignmentKeys) {
    const normalize = key === 'active_author' || key === 'assigned_editor' ? name : names;
    const next = normalize(data[key]);
    const prior = normalize(before[key]);
    if (!editor && !same(next, prior) && !(key === 'active_author' && !old && next === actor.userId)) {
      throw new ArticleInputError('Only editors may change article assignments.');
    }
    data[key] = next;
  }
  const overrideStage = canOverrideEditorialStage(actor.roles) && Boolean(data.active_author);
  if (!old && !overrideStage && !['pitch', 'drafting'].includes(status)) throw new ArticleInputError('Start with a pitch or draft.');
  // Folder placement is editorial organization, not a medical review of the
  // article. Only responsible authors and editors can change it.
  for (const key of folderKeys) {
    if (same(data[key], before[key])) continue;
    if (!editor && !(author && data.active_author === actor.userId)) {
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

  for (const key of creditKeys) {
    const prior = names(before[key]);
    const next = names(data[key]);
    if (!editor && !same(prior, next)) throw new ArticleInputError('Only editors may change contribution credits.');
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
      const roles = userId === actor.userId ? actor.roles : await reviewerRoles(userId);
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
  const active = author && data.active_author === actor.userId;
  const assignedReviewer = (actor.roles.includes('reviewer') && professionalAssignments.includes(actor.userId))
    || (actor.roles.includes('student_reviewer') && studentAssignments.includes(actor.userId));
  if (!editor && !active && !assignedReviewer) throw new ArticleInputError('You are not assigned to this article.');
  if (!editor && !active && aiAssistanceDeclaration(data) !== aiAssistanceDeclaration(before)) {
    throw new ArticleInputError('Only the active author or an editor may change the AI declaration.');
  }
  const normalizedDeclaration = normalizeAiAssistance(data);
  delete data.ai_assisted;
  Object.assign(data, normalizedDeclaration);
  if (!editor && !active && revisionChanged()) throw new ArticleInputError('Reviewers may annotate an article but may not edit its content.');
  if (!editor && status !== oldStatus && !(active && (
    (oldStatus === 'accepted' && status === 'drafting')
    || (oldStatus === 'drafting' && status === 'in_review')
    || (oldStatus === 'in_review' && status === 'drafting')
  ))) throw new ArticleInputError('This workflow transition requires an editor.');

  // Never trust client-supplied review history, dates or reviewer credits.
  const records = articleReviewHistory(before.review_history);
  let legacyRevisions: (string | undefined)[] | undefined;
  const matchesCurrentReview = (record: ReviewRecord) => {
    if (record.revision === currentRevision()) return true;
    legacyRevisions ??= [legacyArticleRevisionFingerprint(body, data, authors), ...legacySnomedRevisionFingerprints(body, data, authors)];
    return legacyRevisions.includes(record.revision);
  };
  if (request) {
    if (!old || revisionChanged() || !['in_review', 'approved'].includes(oldStatus) || status !== oldStatus || publishing) {
      throw new ArticleInputError('Save the article in review before recording a review of that revision.');
    }
    if (request.confirmed !== true || !['student', 'professional'].includes(request.kind)
      || typeof request.reviewer !== 'string' || !editorialUserId.test(request.reviewer)) {
      throw new ArticleInputError('An explicit review confirmation is required.');
    }
    const reviewer = request.reviewer;
    if (!editor && reviewer !== actor.userId) throw new ArticleInputError('Only an editor may record a proxy review.');
    const assigned = request.kind === 'student' ? studentAssignments : professionalAssignments;
    const priorAssigned = names(before[request.kind === 'student' ? 'assigned_student_reviewers' : 'assigned_reviewers']);
    if (authors.includes(reviewer) || data.active_author === reviewer) throw new ArticleInputError('Authors cannot review their own article.');
    if (!assigned.includes(reviewer) || !priorAssigned.includes(reviewer)) throw new ArticleInputError('The reviewer must be assigned before recording review.');
    const role = request.kind === 'student' ? 'student_reviewer' : 'reviewer';
    const roles = reviewer === actor.userId ? actor.roles : await reviewerRoles(reviewer);
    if (!roles.includes(role)) throw new ArticleInputError('The reviewer does not have the required review role.');
    const current = currentRevision();
    if (!records.some(record => record.kind === request.kind && record.reviewer === reviewer && matchesCurrentReview(record))) {
      const record: ReviewRecord = { reviewer, kind: request.kind, revision: current, reviewed_at: now.toISOString(), recorded_by: actor.userId };
      if (reviewSourceCommit && /^[a-f0-9]{40}$/.test(reviewSourceCommit)) record.source_commit = reviewSourceCommit;
      records.push(record);
    }
    status = 'approved';
  }

  // A changed approved article returns to drafting; an old approval is never
  // silently transferred to a modified revision.
  const currentReviews = records.filter(record => matchesCurrentReview(record)
    && !authors.includes(record.reviewer) && data.active_author !== record.reviewer);
  const formal = currentReviews.filter(record => record.kind === 'professional');
  if (publishing) {
    if (!editor || status !== 'published' || (!overrideStage && (oldStatus !== 'approved' || revisionChanged()))) {
      throw new ArticleInputError('Publish only a saved approved revision.');
    }
  } else {
    if (status === 'published') throw new ArticleInputError('Use the publication workflow to publish.');
    if (status === 'approved' && oldStatus !== 'approved' && !request) {
      if (!editor || (!overrideStage && (!old || oldStatus !== 'in_review' || revisionChanged()))) {
        throw new ArticleInputError('An editor must approve the saved revision in review.');
      }
    }
    if (oldStatus === 'approved' && !request && (!overrideStage || status === oldStatus) && revisionChanged()) status = 'drafting';
  }
  if ((!overrideStage || request) && ['in_review', 'approved', 'published'].includes(status) && (!authors.length || !authors.includes(String(data.active_author)))) {
    throw new ArticleInputError('Credit the responsible active author before submitting for review.');
  }
  if ((publishing || (status !== oldStatus && ['in_review', 'approved', 'published'].includes(status)))
    && aiAssistanceDeclaration(data) === 'unknown') throw new ArticleInputError('Complete the AI declaration before submitting for review or publication.');
  data.review_status = status;
  data.review_history = records;
  data.student_reviewers = [...new Set(currentReviews.filter(record => record.kind === 'student').map(record => record.reviewer))];
  data.reviewers = [...new Set(formal.map(record => record.reviewer))];
  if (formal.length) data.last_medical_review = formal.map(record => record.reviewed_at).sort().at(-1)!.slice(0, 10);
  else delete data.last_medical_review;
  return { content: body, data };
}
