/** @jest-environment node */
import type { EditorialActor } from '@/lib/editorial-access';
import matter from 'gray-matter';
import { parseArticleDocument, stringifyArticleDocument } from '@/lib/article-document';
import {
  assertArticlePath, assertExpectedRevision, draftFromPublished, prepareEditorialDocument,
  type ReviewRequest,
} from '@/lib/editorial-review';

const editor: EditorialActor = { username: 'sira', roles: ['author', 'editor', 'student_reviewer'] };
const kk: EditorialActor = { username: 'kk', roles: ['author', 'student_reviewer'] };
const professor: EditorialActor = { username: 'prof', roles: ['reviewer'] };
const roles = async (name: string) => name === 'prof' ? professor.roles : name === 'kk' ? kk.roles : [];
const now = new Date('2026-12-12T03:04:05Z');
const initial = matter.stringify('# Bacteria\n\nOriginal text.\n', {
  title: 'Bacteria', active_author: 'sira', authors: ['sira'], editors: ['kk'],
  assigned_editor: 'kk', assigned_student_reviewers: ['kk'], assigned_reviewers: ['prof'],
  review_status: 'in_review',
});

function edit(content: string, fields: Record<string, unknown>, body?: string) {
  const parsed = parseArticleDocument(content);
  return stringifyArticleDocument(body ?? parsed.content, { ...parsed.data, ...fields });
}
function save(previous: string | null, proposed: string, actor = editor, request?: ReviewRequest, publishing = false) {
  return prepareEditorialDocument({ previous, proposed, actor, request, publishing, reviewerRoles: roles, now });
}
const studentRequest: ReviewRequest = { kind: 'student', reviewer: 'kk', confirmed: true };
const professorRequest: ReviewRequest = { kind: 'professional', reviewer: 'prof', confirmed: true };

describe('Editorial credits and review custody', () => {
  it('uses saved section labels to authorize editorial decisions on an existing draft', async () => {
    const actor = { username: 'sira', roles: ['section_editor', 'author'], scope: { divisions: [], sections: ['Bacteria'] } };
    const labeled = edit(initial, { editorial_section: ['Bacteria'] });
    const approval = edit(labeled, { review_status: 'approved' });
    await expect(save(initial, labeled, actor)).rejects.toThrow('gain editorial access');
    await expect(save(labeled, approval, actor)).resolves.toContain('review_status: approved');
  });

  it('approves and permits publication after student review, preserving the review in history when the student becomes a co-author', async () => {
    const student = await save(initial, initial, kk, studentRequest);
    expect(matter(student).data).toMatchObject({ student_reviewers: ['kk'], reviewers: [], review_status: 'approved' });
    expect(matter(student).data.last_medical_review).toBeUndefined();
    const studentPublished = await save(student, edit(student, { review_status: 'published' }), editor, undefined, true);
    expect(matter(studentPublished).data).toMatchObject({ review_status: 'published', student_reviewers: ['kk'], reviewers: [] });
    expect(matter(studentPublished).data.last_medical_review).toBeUndefined();
    const expanded = await save(student, edit(student, { authors: ['kk'], active_author: 'kk', review_status: 'drafting' },
      '# Bacteria\n\nExpanded teaching text.\n'));
    expect(matter(expanded).data).toMatchObject({ authors: ['sira', 'kk'], editors: ['kk'], assigned_student_reviewers: [], student_reviewers: [], reviewers: [], review_history: [{ reviewer: 'kk' }] });
    const submitted = await save(expanded, edit(expanded, { review_status: 'in_review' }), kk);
    const reviewed = await save(submitted, submitted, professor, professorRequest);
    expect(matter(reviewed).data).toMatchObject({
      authors: ['sira', 'kk'], editors: ['kk'], student_reviewers: [], reviewers: ['prof'],
      review_status: 'approved', last_medical_review: '2026-12-12',
    });
    const published = await save(reviewed, edit(reviewed, { review_status: 'published' }), editor, undefined, true);
    expect(matter(published).data.review_status).toBe('published');
    expect(matter(draftFromPublished(published)).data.review_status).toBe('drafting');
  });

  it('records a qualified proxy, invalidates review on content or author changes, and ignores forged credits and dates', async () => {
    const reviewed = await save(initial, initial, editor, professorRequest);
    expect(matter(reviewed).data.review_history[0]).toMatchObject({ reviewer: 'prof', recorded_by: 'sira' });
    const forged = edit(reviewed, { reviewers: ['fake'], last_medical_review: '2099-01-01', review_history: [] });
    expect(matter(await save(reviewed, forged)).data).toMatchObject({ reviewers: ['prof'], last_medical_review: '2026-12-12' });
    const changed = await save(reviewed, edit(reviewed, { references: [{ id: 'new', text: 'new source' }] }));
    expect(matter(changed).data).toMatchObject({ review_status: 'drafting', reviewers: [], review_history: [{ reviewer: 'prof' }] });
    expect(matter(changed).data.last_medical_review).toBeUndefined();
    await expect(save(reviewed, edit(reviewed, { review_status: 'published', title: 'Different title' }), editor, undefined, true)).rejects.toThrow('approved revision');
    const credited = await save(reviewed, edit(reviewed, { authors: ['sira', 'kk'] }));
    expect(matter(credited).data).toMatchObject({ review_status: 'drafting', reviewers: [] });
  });

  it('rejects unauthorized, unassigned, unqualified and self review, even if an editor attempts to proxy it', async () => {
    await expect(save(initial, initial, { username: 'outsider', roles: [] })).rejects.toThrow('Forbidden');
    await expect(save(initial, initial, { username: 'outsider', roles: ['reviewer'] }, professorRequest)).rejects.toThrow('not assigned');
    await expect(save(initial, initial, kk, professorRequest)).rejects.toThrow('proxy');
    const wrong = edit(initial, { assigned_reviewers: ['kk'] });
    await expect(save(wrong, wrong, editor, { kind: 'professional', reviewer: 'kk', confirmed: true })).rejects.toThrow('required review role');
    const self = edit(initial, { authors: ['sira', 'KK'] });
    await expect(save(self, self, editor, studentRequest)).rejects.toThrow('Authors cannot review');
    await expect(save(initial, edit(initial, { review_status: 'approved' }), kk)).rejects.toThrow('requires an editor');
    await expect(save(initial, edit(initial, { authors: ['sira', 'kk'] }), kk)).rejects.toThrow('contribution credits');
    await expect(save(initial, edit(initial, {}, 'New clinical text'), professor)).rejects.toThrow('may not edit');
    await expect(save(initial, edit(initial, {}, 'New clinical text'), editor, professorRequest)).rejects.toThrow('Save the article');
  });

  it.each([editor, { username: 'admin', roles: ['admin'] }])('allows $username to approve and publish without review credit', async (actor) => {
    const unreviewed = edit(initial, { assigned_reviewers: [], assigned_student_reviewers: [] });
    const approved = await save(unreviewed, edit(unreviewed, { review_status: 'approved' }), actor);
    expect(matter(approved).data).toMatchObject({ review_status: 'approved', review_history: [], student_reviewers: [], reviewers: [] });
    expect(matter(approved).data.last_medical_review).toBeUndefined();
    const published = await save(approved, edit(approved, { review_status: 'published' }), actor, undefined, true);
    expect(matter(published).data).toMatchObject({ review_status: 'published', review_history: [], student_reviewers: [], reviewers: [] });
    expect(matter(published).data.last_medical_review).toBeUndefined();
    await expect(save(unreviewed, edit(unreviewed, { review_status: 'approved' }, 'Changed content'), actor)).rejects.toThrow('saved revision');
    await expect(save(unreviewed, edit(unreviewed, { review_status: 'published' }), actor, undefined, true)).rejects.toThrow('approved revision');
    await expect(save(approved, edit(approved, { review_status: 'published' }), { username: 'sira', roles: ['author'] }, undefined, true)).rejects.toThrow('requires an editor');
    const changed = await save(approved, edit(approved, {}, 'Changed content'), actor);
    expect(matter(changed).data.review_status).toBe('drafting');
  });

  it('allows editorial annotation and reassignment without attributing review to assignees', async () => {
    const annotated = edit(initial, { comments: [{ id: 'comment_123' }] },
      '# Bacteria\n\n<mark data-comment-id="comment_123">Original text.</mark>\n');
    const saved = await save(initial, annotated, professor);
    expect(matter(saved).data).toMatchObject({ student_reviewers: [], reviewers: [], review_history: [] });
    const reviewed = await save(saved, saved, professor, professorRequest);
    const reassigned = await save(reviewed, edit(reviewed, { assigned_reviewers: [], editors: ['sira'] }));
    expect(matter(reassigned).data).toMatchObject({ reviewers: ['prof'], editors: ['kk', 'sira'], review_status: 'approved' });
  });

  it('allows editorial folder placement without invalidating independent medical review', async () => {
    const reviewed = await save(initial, initial, professor, professorRequest);
    const reorganized = edit(reviewed, { editorial_division: 'Medical Microbiology, Microbiology', editorial_section: ['Bacteria'] });
    await expect(save(reviewed, reorganized, professor)).rejects.toThrow('active author or an editor');
    const saved = await save(reviewed, reorganized);
    expect(matter(saved).data).toMatchObject({
      editorial_division: ['Microbiology'], editorial_section: ['Bacteria'], review_status: 'approved', reviewers: ['prof'],
    });
    expect(matter(saved).data.review_history).toEqual(matter(reviewed).data.review_history);
    await expect(save(reviewed, edit(reviewed, { editorial_section: { invalid: true } }))).rejects.toThrow('text labels');
  });

  it('rejects new review assignments for authors or users lacking the relevant role', async () => {
    await expect(save(initial, edit(initial, { assigned_reviewers: ['kk'] }))).rejects.toThrow('required review role');
    await expect(save(initial, edit(initial, { assigned_student_reviewers: ['sira'] }))).rejects.toThrow('Authors cannot be assigned');
    const unassigned = edit(initial, { assigned_reviewers: [] });
    const assigned = await save(unassigned, edit(unassigned, { assigned_reviewers: ['prof'] }));
    expect(matter(assigned).data).toMatchObject({ assigned_reviewers: ['prof'], reviewers: [] });
  });

  it('requires saved revision identity and constrains write paths', () => {
    expect(() => assertExpectedRevision('sha1', 'sha2')).toThrow('Reload');
    expect(() => assertExpectedRevision(null, undefined)).toThrow('Reload');
    expect(() => assertExpectedRevision(null, null)).not.toThrow();
    expect(() => assertArticlePath('webapp/content/docs/editorial/bacteria-123.md')).not.toThrow();
    expect(() => assertArticlePath('webapp/content/docs/editorial/../guidelines/test.md')).toThrow('Invalid');
    expect(() => assertArticlePath('webapp/content/docs/articles/bacteria.md')).toThrow('Invalid');
  });
});
