import { createHash } from 'node:crypto';
import matter from 'gray-matter';
import MarkdownIt from 'markdown-it';
import { editorialFolderValues } from './editorial-folders';

export type ReviewKind = 'student' | 'professional';
export interface ReviewRequest {
  kind: ReviewKind;
  reviewer: string;
  confirmed: true;
}
interface ReviewRecord {
  reviewer: string;
  kind: ReviewKind;
  revision: string;
  reviewed_at: string;
  recorded_by: string;
}
export interface EditorialActor {
  username: string;
  roles: string[];
}

const statuses = ['pitch', 'accepted', 'drafting', 'in_review', 'approved', 'published'];
const assignmentKeys = ['active_author', 'assigned_editor', 'assigned_student_reviewers', 'assigned_reviewers'];
const creditKeys = ['authors', 'editors'];
const derivedKeys = ['student_reviewers', 'reviewers', 'review_history', 'last_medical_review'];
const folderKeys = ['editorial_division', 'editorial_section'];
const nonContentKeys = new Set([...assignmentKeys, ...creditKeys, ...derivedKeys, ...folderKeys, 'review_status', 'comments', 'media_inventory']);

export const isEditorialRole = (role: string) =>
  ['admin', 'editor', 'author', 'student_reviewer', 'reviewer'].includes(role);

export const rolesFromMetadata = (metadata: { roles?: unknown } | null | undefined): string[] =>
  Array.isArray(metadata?.roles) ? metadata.roles.filter((role): role is string => typeof role === 'string') : [];

function names(value: unknown): string[] {
  if (value == null || value === '') return [];
  const list = typeof value === 'string' ? value.split(',').map(name => name.trim()) : value;
  if (!Array.isArray(list) || list.some(name => typeof name !== 'string' || !/^[A-Za-z0-9_.-]{1,100}$/.test(name) || name === '.' || name === '..')) {
    throw new Error('Credits and assignments must contain valid ThaiOML usernames.');
  }
  return [...new Set(list.map(name => name.toLowerCase()))];
}

function name(value: unknown): string {
  const list = names(value);
  if (list.length > 1) throw new Error('This assignment requires a single username.');
  return list[0] || '';
}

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

function revision(body: string, data: Record<string, unknown>) {
  const content = Object.fromEntries(Object.entries(data).filter(([key]) => !nonContentKeys.has(key)));
  return createHash('sha256').update(JSON.stringify(canonical({
    body: reviewBody(body), content, authors: names(data.authors).sort(),
  }))).digest('hex');
}

function history(value: unknown): ReviewRecord[] {
  if (!Array.isArray(value)) return [];
  return value.filter((record): record is ReviewRecord =>
    record && typeof record.reviewer === 'string'
    && ['student', 'professional'].includes(record.kind)
    && typeof record.revision === 'string' && /^[a-f0-9]{64}$/.test(record.revision)
    && typeof record.reviewed_at === 'string' && !Number.isNaN(Date.parse(record.reviewed_at))
    && typeof record.recorded_by === 'string');
}

function same(a: unknown, b: unknown) {
  return JSON.stringify(canonical(a)) === JSON.stringify(canonical(b));
}

export function assertArticlePath(path: string, folder: 'editorial' | 'articles' = 'editorial') {
  if (!new RegExp('^webapp/content/docs/' + folder + '/[A-Za-z0-9][A-Za-z0-9_-]*\\.md$').test(path)) {
    throw new Error('Invalid article path.');
  }
}

export function assertExpectedRevision(actual: string | null, expected: string | null | undefined) {
  if (actual !== expected) throw new Error('The article has changed. Reload it before saving or reviewing.');
}

export function draftFromPublished(content: string) {
  const { data, content: body } = matter(content, {});
  return matter.stringify(body, { ...data, review_status: 'drafting' });
}

export function canAccessEditorialDocument(content: string, actor: EditorialActor) {
  if (actor.roles.some(role => role === 'admin' || role === 'editor')) return true;
  return canAccessEditorialMetadata(matter(content, {}).data, actor);
}

export function canAccessEditorialMetadata(data: Record<string, unknown>, actor: EditorialActor) {
  if (actor.roles.some(role => role === 'admin' || role === 'editor')) return true;
  const username = actor.username.toLowerCase();
  return (actor.roles.includes('author') && name(data.active_author) === username)
    || (actor.roles.includes('student_reviewer') && names(data.assigned_student_reviewers).includes(username))
    || (actor.roles.includes('reviewer') && names(data.assigned_reviewers).includes(username));
}

/** All completed review credits are derived on the server from trusted history.
 * The caller supplies a role lookup for the selected reviewer (including proxies).
 */
export async function prepareEditorialDocument({
  previous, proposed, actor, request, publishing = false, reviewerRoles,
  now = new Date(),
}: {
  previous: string | null;
  proposed: string;
  actor: EditorialActor;
  request?: ReviewRequest;
  publishing?: boolean;
  reviewerRoles: (username: string) => Promise<string[]>;
  now?: Date;
}): Promise<string> {
  if (!actor.username || !actor.roles.some(isEditorialRole)) throw new Error('Forbidden');
  actor = { ...actor, username: actor.username.toLowerCase() };
  const old = previous ? matter(previous, {}) : null;
  const before = old?.data ?? {};
  const { data, content: body } = matter(proposed, {});
  const editor = actor.roles.some(role => role === 'editor' || role === 'admin');
  const author = actor.roles.includes('author');
  const oldStatus = before.review_status || 'pitch';
  let status = data.review_status || 'pitch';
  if (!statuses.includes(status)) throw new Error('Invalid review status.');
  if (!old && !editor && (!author || status !== 'pitch')) throw new Error('Only authors may create a pitch.');
  if (!old && !['pitch', 'drafting'].includes(status)) throw new Error('Start with a pitch or draft.');

  for (const key of assignmentKeys) {
    const normalize = key === 'active_author' || key === 'assigned_editor' ? name : names;
    const next = normalize(data[key]);
    const prior = normalize(before[key]);
    if (!editor && !same(next, prior) && !(key === 'active_author' && !old && next === actor.username)) {
      throw new Error('Only editors may change article assignments.');
    }
    data[key] = next;
  }
  // Folder placement is editorial organization, not a medical review of the
  // article. Only responsible authors and editors can change it.
  for (const key of folderKeys) {
    if (same(data[key], before[key])) continue;
    if (!editor && !(author && data.active_author === actor.username)) {
      throw new Error('Only the active author or an editor may change virtual folders.');
    }
    const value = data[key];
    if (value != null && typeof value !== 'string'
      && (!Array.isArray(value) || value.some(item => typeof item !== 'string'))) {
      throw new Error('Virtual folders must contain text labels.');
    }
    data[key] = editorialFolderValues(value);
  }
  for (const key of creditKeys) {
    const prior = names(before[key]);
    const next = names(data[key]);
    if (!editor && !same(prior, next)) throw new Error('Only editors may change contribution credits.');
    // Contributions survive changes of assignment; review credits are separate.
    data[key] = [...new Set([...prior, ...next])];
  }
  const authors = names(data.authors);
  // Check new reviewer assignments when they are made. Legacy assignments can
  // remain until an editor updates them, but cannot establish review credit.
  for (const [key, role] of [['assigned_student_reviewers', 'student_reviewer'], ['assigned_reviewers', 'reviewer']] as const) {
    const prior = names(before[key]);
    const assigned = names(data[key]);
    for (const username of assigned.filter(username => !prior.includes(username))) {
      if (authors.includes(username) || data.active_author === username) {
        throw new Error('Authors cannot be assigned to review their own article.');
      }
      const roles = username === actor.username ? actor.roles : await reviewerRoles(username);
      if (!roles.includes(role)) throw new Error(`@${username} does not have the required review role.`);
    }
    // A reviewer who subsequently becomes an author is no longer assigned
    // to review the article; the historical confirmation remains recorded.
    data[key] = assigned.filter(username => !authors.includes(username) && data.active_author !== username);
  }
  const studentAssignments = names(data.assigned_student_reviewers);
  const professionalAssignments = names(data.assigned_reviewers);
  const current = revision(body, data);
  const priorRevision = old ? revision(old.content, before) : null;
  const changed = priorRevision !== current;
  const active = author && data.active_author === actor.username;
  const assignedReviewer = (actor.roles.includes('reviewer') && professionalAssignments.includes(actor.username))
    || (actor.roles.includes('student_reviewer') && studentAssignments.includes(actor.username));
  if (!editor && !active && !assignedReviewer) throw new Error('You are not assigned to this article.');
  if (!editor && !active && changed) throw new Error('Reviewers may annotate an article but may not edit its content.');
  if (!editor && status !== oldStatus && !(active && (
    (oldStatus === 'accepted' && status === 'drafting')
    || (oldStatus === 'drafting' && status === 'in_review')
    || (oldStatus === 'in_review' && status === 'drafting')
  ))) throw new Error('This workflow transition requires an editor.');

  // Never trust client-supplied review history, dates or reviewer credits.
  const records = history(before.review_history);
  if (request) {
    if (!old || changed || !['in_review', 'approved'].includes(oldStatus) || status !== oldStatus || publishing) {
      throw new Error('Save the article in review before recording a review of that revision.');
    }
    if (request.confirmed !== true || !['student', 'professional'].includes(request.kind)
      || typeof request.reviewer !== 'string' || name(request.reviewer) !== request.reviewer.toLowerCase()) {
      throw new Error('An explicit review confirmation is required.');
    }
    const reviewer = request.reviewer.toLowerCase();
    if (!editor && reviewer !== actor.username) throw new Error('Only an editor may record a proxy review.');
    const assigned = request.kind === 'student' ? studentAssignments : professionalAssignments;
    const priorAssigned = names(before[request.kind === 'student' ? 'assigned_student_reviewers' : 'assigned_reviewers']);
    if (authors.includes(reviewer) || data.active_author === reviewer) throw new Error('Authors cannot review their own article.');
    if (!assigned.includes(reviewer) || !priorAssigned.includes(reviewer)) throw new Error('The reviewer must be assigned before recording review.');
    const role = request.kind === 'student' ? 'student_reviewer' : 'reviewer';
    const roles = reviewer === actor.username ? actor.roles : await reviewerRoles(reviewer);
    if (!roles.includes(role)) throw new Error('The reviewer does not have the required review role.');
    if (!records.some(record => record.kind === request.kind && record.reviewer === reviewer && record.revision === current)) {
      records.push({ reviewer, kind: request.kind, revision: current, reviewed_at: now.toISOString(), recorded_by: actor.username });
    }
    if (request.kind === 'professional') status = 'approved';
  }

  // A changed approved article returns to drafting; an old approval is never
  // silently transferred to a modified revision.
  const currentReviews = records.filter(record => record.revision === current
    && !authors.includes(record.reviewer) && data.active_author !== record.reviewer);
  const formal = currentReviews.filter(record => record.kind === 'professional');
  if (publishing) {
    if (!editor || oldStatus !== 'approved' || changed || status !== 'published' || !formal.length) {
      throw new Error('Publish only a saved, independently reviewed and approved revision.');
    }
  } else {
    if (status === 'published') throw new Error('Use the publication workflow to publish.');
    if (status === 'approved' && !formal.length) {
      if (oldStatus === 'approved') status = 'drafting';
      else throw new Error('A current independent professional review is required for approval.');
    }
    if (changed && oldStatus === 'approved' && !request) status = 'drafting';
  }
  if (['in_review', 'approved', 'published'].includes(status) && (!authors.length || !authors.includes(String(data.active_author)))) {
    throw new Error('Credit the responsible active author before submitting for review.');
  }
  data.review_status = status;
  data.review_history = records;
  data.student_reviewers = [...new Set(currentReviews.filter(record => record.kind === 'student').map(record => record.reviewer))];
  data.reviewers = [...new Set(formal.map(record => record.reviewer))];
  if (formal.length) data.last_medical_review = formal.map(record => record.reviewed_at).sort().at(-1)!.slice(0, 10);
  else delete data.last_medical_review;
  return matter.stringify(body, data);
}
