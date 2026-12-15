/** @jest-environment node */
import type { EditorialActor } from '@/lib/editorial-access';
import matter from 'gray-matter';
import MarkdownIt from 'markdown-it';
import { parseArticleDocument, stringifyArticleDocument } from '@/lib/article-document';
import {
  assertArticlePath, assertExpectedRevision, draftFromPublished, prepareEditorialDocument, legacyArticleRevisionFingerprint,
  type ReviewRequest,
} from '@/lib/editorial-review';

const editor: EditorialActor = { userId: 'user_sira', roles: ['author', 'editor', 'student_reviewer'] };
const kk: EditorialActor = { userId: 'user_kk', roles: ['author', 'student_reviewer'] };
const professor: EditorialActor = { userId: 'user_prof', roles: ['reviewer'] };
const roles = async (name: string) => name === 'user_prof' ? professor.roles : name === 'user_kk' ? kk.roles : [];
const now = new Date('2026-12-12T03:04:05Z');
const initial = matter.stringify('# Bacteria\n\nOriginal text.\n', {
  title: 'Bacteria', active_author: 'user_sira', authors: ['user_sira'], editors: ['user_kk'],
  assigned_editor: 'user_kk', assigned_student_reviewers: ['user_kk'], assigned_reviewers: ['user_prof'],
  review_status: 'in_review',
  ai_assistance: 'none',
});

function edit(content: string, fields: Record<string, unknown>, body?: string) {
  const parsed = parseArticleDocument(content);
  return stringifyArticleDocument(body ?? parsed.content, { ...parsed.data, ...fields });
}
async function save(previous: string | null, proposed: string, actor = editor, request?: ReviewRequest, publishing = false) {
  const document = await prepareEditorialDocument({
    previous: previous ? parseArticleDocument(previous) : null,
    proposed: parseArticleDocument(proposed), actor, request, publishing, reviewerRoles: roles, now,
  });
  return stringifyArticleDocument(document.content, document.data);
}
const studentRequest: ReviewRequest = { kind: 'student', reviewer: 'user_kk', confirmed: true };
const professorRequest: ReviewRequest = { kind: 'professional', reviewer: 'user_prof', confirmed: true };

describe('Editorial credits and review custody', () => {
  it('publishes a numeric SNOMED ID as a string and retains its existing review', async () => {
    const draft = edit(initial, { snomed_id: 38341003 });
    const approved = parseArticleDocument(await save(draft, draft, professor, professorRequest));
    approved.data.snomed_id = 38341003;
    approved.data.review_history[0].revision = legacyArticleRevisionFingerprint(approved.content, approved.data);
    const stored = stringifyArticleDocument(approved.content, approved.data);
    const published = parseArticleDocument(await save(stored, edit(stored, { review_status: 'published' }), editor, undefined, true));
    expect(published.data).toMatchObject({ snomed_id: '38341003', reviewers: ['user_prof'], review_status: 'published' });
    await expect(save(draft, edit(draft, { snomed_id: Number.MAX_SAFE_INTEGER + 1 }))).rejects.toThrow('quoted string');
  });

  it('requires an explicit AI declaration for submission and preserves review credit when it is corrected', async () => {
    const draft = edit(initial, { review_status: 'drafting', ai_assistance: 'unknown' });
    await expect(save(draft, edit(draft, { review_status: 'in_review' }))).rejects.toThrow('AI declaration');
    await expect(save(draft, edit(draft, { ai_assistance: 'invented' }))).rejects.toThrow('valid AI declaration');
    const submitted = await save(draft, edit(draft, { review_status: 'in_review', ai_assistance: 'ai_drafted' }));
    const approved = await save(submitted, submitted, professor, professorRequest);
    await expect(save(approved, edit(approved, { ai_assistance: 'assisted' }), professor)).rejects.toThrow('may change the AI declaration');
    const corrected = parseArticleDocument(await save(approved, edit(approved, { ai_assistance: 'assisted' })));
    expect(corrected.data).toMatchObject({ ai_assistance: 'assisted', review_status: 'approved', reviewers: ['user_prof'] });
  });
  it('renders revisions only when a review or permission check needs them', async () => {
    const render = jest.spyOn(MarkdownIt.prototype, 'render');
    try {
      const updated = await save(initial, edit(initial, {}, 'Updated teaching text.'));
      expect(render).not.toHaveBeenCalled();
      await save(updated, updated, kk, studentRequest);
      expect(render).toHaveBeenCalledTimes(2);
    } finally {
      render.mockRestore();
    }
  });

  it('preserves a legacy recorded review when the redundant title is removed', async () => {
    const approved = parseArticleDocument(await save(initial, initial, kk, studentRequest));
    const legacy = legacyArticleRevisionFingerprint(approved.content, approved.data);
    approved.data.review_history[0].revision = legacy;
    const stored = stringifyArticleDocument(approved.content, approved.data);
    const migrated = edit(stored, {}, 'Original text.\n');
    const saved = parseArticleDocument(await save(stored, migrated));
    expect(saved.data).toMatchObject({ review_status: 'approved', student_reviewers: ['user_kk'], review_history: [{ revision: legacy }] });
    const changed = parseArticleDocument(await save(migrated, edit(migrated, { title: 'Another title' })));
    expect(changed.data).toMatchObject({ review_status: 'drafting', student_reviewers: [] });
  });

  it('validates terminology metadata and invalidates approvals after alias or mapping changes', async () => {
    const approved = await save(initial, initial, kk, studentRequest);
    await expect(save(approved, edit(approved, { synonyms: ['Valid', 123] }))).rejects.toThrow('Synonyms');
    await expect(save(approved, edit(approved, { snomed_links: { Invalid: 'bad' } }))).rejects.toThrow('Invalid terminology mapping');
    const changed = await save(approved, edit(approved, { synonyms: ['ABC'], snomed_links: { ABC: '123 | A concept' } }));
    expect(matter(changed).data).toMatchObject({ review_status: 'drafting', student_reviewers: [], review_history: [{ reviewer: 'user_kk' }] });
  });
  it('uses saved section labels to authorize editorial decisions on an existing draft', async () => {
    const actor = {
      userId: 'user_sira', roles: ['section_editor', 'author'],
      scope: { divisions: [], sections: ['Medicine / Cardiology'] },
    };
    const labeled = edit(initial, { editorial_division: ['Medicine'], editorial_section: ['Medicine / Cardiology'] });
    const approval = edit(labeled, { review_status: 'approved' });
    await expect(save(initial, labeled, actor)).rejects.toThrow('gain editorial access');
    await expect(save(labeled, approval, actor)).resolves.toContain('review_status: approved');

    const pediatric = edit(initial, { editorial_division: ['Pediatrics'], editorial_section: ['Pediatrics / Cardiology'] });
    await expect(save(pediatric, edit(pediatric, { review_status: 'approved' }), actor)).rejects.toThrow('requires an editor');
  });

  it('approves and permits publication after student review, preserving the review in history when the student becomes a co-author', async () => {
    const student = await save(initial, initial, kk, studentRequest);
    expect(matter(student).data).toMatchObject({ student_reviewers: ['user_kk'], reviewers: [], review_status: 'approved' });
    expect(matter(student).data.last_medical_review).toBeUndefined();
    const studentPublished = await save(student, edit(student, { review_status: 'published' }), editor, undefined, true);
    expect(matter(studentPublished).data).toMatchObject({ review_status: 'published', student_reviewers: ['user_kk'], reviewers: [] });
    expect(matter(studentPublished).data.last_medical_review).toBeUndefined();
    const expanded = await save(student, edit(student, { authors: ['user_kk'], active_author: 'user_kk', review_status: 'drafting' },
      '# Bacteria\n\nExpanded teaching text.\n'));
    expect(matter(expanded).data).toMatchObject({ authors: ['user_sira', 'user_kk'], editors: ['user_kk'], assigned_student_reviewers: [], student_reviewers: [], reviewers: [], review_history: [{ reviewer: 'user_kk' }] });
    const submitted = await save(expanded, edit(expanded, { review_status: 'in_review' }), kk);
    const reviewed = await save(submitted, submitted, professor, professorRequest);
    expect(matter(reviewed).data).toMatchObject({
      authors: ['user_sira', 'user_kk'], editors: ['user_kk'], student_reviewers: [], reviewers: ['user_prof'],
      review_status: 'approved', last_medical_review: '2026-12-12',
    });
    const published = await save(reviewed, edit(reviewed, { review_status: 'published' }), editor, undefined, true);
    expect(matter(published).data.review_status).toBe('published');
    expect(matter(draftFromPublished(published)).data.review_status).toBe('drafting');
  });

  it('records a qualified proxy, invalidates review on content or author changes, and ignores forged credits and dates', async () => {
    const reviewed = await save(initial, initial, editor, professorRequest);
    expect(matter(reviewed).data.review_history[0]).toMatchObject({ reviewer: 'user_prof', recorded_by: 'user_sira' });
    const forged = edit(reviewed, { reviewers: ['fake'], last_medical_review: '2099-01-01', review_history: [] });
    expect(matter(await save(reviewed, forged)).data).toMatchObject({ reviewers: ['user_prof'], last_medical_review: '2026-12-12' });
    const changed = await save(reviewed, edit(reviewed, { references: [{ id: 'new', text: 'new source' }] }));
    expect(matter(changed).data).toMatchObject({ review_status: 'drafting', reviewers: [], review_history: [{ reviewer: 'user_prof' }] });
    expect(matter(changed).data.last_medical_review).toBeUndefined();
    await expect(save(reviewed, edit(reviewed, { review_status: 'published', title: 'Different title' }), editor, undefined, true)).rejects.toThrow('approved revision');
    const credited = await save(reviewed, edit(reviewed, { authors: ['user_sira', 'user_kk'] }));
    expect(matter(credited).data).toMatchObject({ review_status: 'drafting', reviewers: [] });
  });

  it.each([
    ['details', 'Start daily.&#10;Reassess after 4 weeks.', 'Start daily.&#10;Reassess after 8 weeks.'],
    ['reference IDs', 'data-treatment-refs="first"', 'data-treatment-refs="second"'],
  ])('invalidates medical review when treatment %s change without changing visible text', async (_kind, before, after) => {
    const draft = edit(initial, {
      references: [{ id: 'first', text: 'First source' }, { id: 'second', text: 'Second source' }],
    }, 'Use <span data-treatment-details="Start daily.&#10;Reassess after 4 weeks." data-treatment-refs="first">**Drug**</span>.\n');
    const reviewed = await save(draft, draft, professor, professorRequest);
    const previous = parseArticleDocument(reviewed);
    expect(previous.data).toMatchObject({ review_status: 'approved', reviewers: ['user_prof'], last_medical_review: '2026-12-12' });
    expect(parseArticleDocument(await save(reviewed, reviewed)).data).toMatchObject({ review_status: 'approved', reviewers: ['user_prof'] });
    const revisedBody = previous.content.replace(before, after);
    expect(revisedBody).not.toEqual(previous.content);
    expect(revisedBody).toContain('>**Drug**</span>');
    const revised = edit(reviewed, {}, revisedBody);
    await expect(save(reviewed, revised, professor)).rejects.toThrow('may not edit');
    await expect(save(reviewed, edit(revised, { review_status: 'published' }), editor, undefined, true)).rejects.toThrow('approved revision');
    const saved = parseArticleDocument(await save(reviewed, revised));
    expect(saved.data).toMatchObject({ review_status: 'drafting', reviewers: [], student_reviewers: [] });
    expect(saved.data.last_medical_review).toBeUndefined();
    expect(saved.data.review_history).toEqual(previous.data.review_history);
    expect(saved.data.references).toEqual(previous.data.references);
  });

  it('rejects unauthorized, unassigned, unqualified and self review, even if an editor attempts to proxy it', async () => {
    await expect(save(initial, initial, { userId: 'user_outsider', roles: [] })).rejects.toThrow('Forbidden');
    await expect(save(initial, initial, { userId: 'user_outsider', roles: ['reviewer'] }, professorRequest)).rejects.toThrow('not assigned');
    await expect(save(initial, initial, kk, professorRequest)).rejects.toThrow('proxy');
    const wrong = edit(initial, { assigned_reviewers: ['user_kk'] });
    await expect(save(wrong, wrong, editor, { kind: 'professional', reviewer: 'user_kk', confirmed: true })).rejects.toThrow('required review role');
    const self = edit(initial, { authors: ['user_sira', 'user_kk'] });
    await expect(save(self, self, editor, studentRequest)).rejects.toThrow('Authors cannot review');
    await expect(save(initial, edit(initial, { review_status: 'approved' }), kk)).rejects.toThrow('requires an editor');
    await expect(save(initial, edit(initial, { authors: ['user_sira', 'user_kk'] }), kk)).rejects.toThrow('contribution credits');
    await expect(save(initial, edit(initial, {}, 'New clinical text'), professor)).rejects.toThrow('may not edit');
    await expect(save(initial, edit(initial, {}, 'New clinical text'), editor, professorRequest)).rejects.toThrow('Save the article');
  });

  it('allows an editor to approve and publish without review credit', async () => {
    const actor = editor;
    const unreviewed = edit(initial, { assigned_reviewers: [], assigned_student_reviewers: [] });
    const approved = await save(unreviewed, edit(unreviewed, { review_status: 'approved' }), actor);
    expect(matter(approved).data).toMatchObject({ review_status: 'approved', review_history: [], student_reviewers: [], reviewers: [] });
    expect(matter(approved).data.last_medical_review).toBeUndefined();
    const published = await save(approved, edit(approved, { review_status: 'published' }), actor, undefined, true);
    expect(matter(published).data).toMatchObject({ review_status: 'published', review_history: [], student_reviewers: [], reviewers: [] });
    expect(matter(published).data.last_medical_review).toBeUndefined();
    await expect(save(unreviewed, edit(unreviewed, { review_status: 'approved' }, 'Changed content'), actor)).rejects.toThrow('saved revision');
    await expect(save(unreviewed, edit(unreviewed, { review_status: 'published' }), actor, undefined, true)).rejects.toThrow('approved revision');
    await expect(save(approved, edit(approved, { review_status: 'published' }), { userId: 'user_sira', roles: ['author'] }, undefined, true)).rejects.toThrow('requires an editor');
    const changed = await save(approved, edit(approved, {}, 'Changed content'), actor);
    expect(matter(changed).data.review_status).toBe('drafting');
  });

  it.each(['admin', 'editor_in_chief'])('allows %s to move an assigned article between any stages without creating credits', async (role) => {
    const actor = { userId: 'user_admin', roles: [role] };
    const stages = ['pitch', 'accepted', 'drafting', 'in_review', 'approved'];
    const assigned = edit(initial, { authors: [], assigned_reviewers: [], assigned_student_reviewers: [] });
    for (const from of stages) {
      const previous = edit(assigned, { review_status: from });
      for (const to of [...stages, 'published']) {
        const result = await save(previous, edit(previous, { review_status: to }), actor, undefined, to === 'published');
        expect(matter(result).data).toMatchObject({ review_status: to, authors: [], reviewers: [], student_reviewers: [], review_history: [] });
      }
    }
    const pitch = edit(assigned, { review_status: 'pitch' });
    const approved = await save(pitch, edit(pitch, { review_status: 'approved' }, 'New content'), actor);
    expect(matter(approved).data.review_status).toBe('approved');
    expect(matter(await save(approved, edit(approved, { review_status: 'accepted' }, 'Changed content'), actor)).data.review_status).toBe('accepted');
    expect(matter(await save(null, edit(pitch, { review_status: 'published' }), actor, undefined, true)).data.review_status).toBe('published');
    const unassigned = edit(pitch, { active_author: '' });
    await expect(save(unassigned, edit(unassigned, { review_status: 'approved' }), actor)).rejects.toThrow();
    await expect(save(unassigned, edit(unassigned, { review_status: 'published' }), actor, undefined, true)).rejects.toThrow();
  });

  it('allows editorial annotation and reassignment without attributing review to assignees', async () => {
    const annotated = edit(initial, { comments: [{ id: 'comment_123' }] },
      '# Bacteria\n\n<mark data-comment-id="comment_123">Original text.</mark>\n');
    const saved = await save(initial, annotated, professor);
    expect(matter(saved).data).toMatchObject({ student_reviewers: [], reviewers: [], review_history: [] });
    const reviewed = await save(saved, saved, professor, professorRequest);
    const reassigned = await save(reviewed, edit(reviewed, { assigned_reviewers: [], editors: ['user_sira'] }));
    expect(matter(reassigned).data).toMatchObject({ reviewers: ['user_prof'], editors: ['user_kk', 'user_sira'], review_status: 'approved' });
  });

  it('allows editorial folder placement without invalidating independent medical review', async () => {
    const reviewed = await save(initial, initial, professor, professorRequest);
    const legacy = edit(reviewed, { editorial_division: 'Medical Microbiology', editorial_section: 'Bacteria' });
    const reorganized = edit(legacy, {
      editorial_division: ['Microbiology', 'Medicine'], editorial_section: ['Bacteria', 'Medicine / Cardiology'],
    });
    await expect(save(legacy, reorganized, professor)).rejects.toThrow('active author or an editor');
    const saved = await save(legacy, reorganized);
    expect(matter(saved).data).toMatchObject({
      editorial_division: ['Microbiology', 'Medicine'], editorial_section: ['Bacteria', 'Medicine / Cardiology'], review_status: 'approved', reviewers: ['user_prof'],
    });
    expect(matter(saved).data.review_history).toEqual(matter(reviewed).data.review_history);
    await expect(save(reviewed, edit(reviewed, { editorial_section: { invalid: true } }))).rejects.toThrow('text labels');
  });

  it('requires predefined folder labels and their parent division on article saves', async () => {
    await expect(save(initial, edit(initial, { editorial_division: ['Teaching'] }))).rejects.toThrow('predefined list');
    await expect(save(initial, edit(initial, { editorial_section: ['Medicine / Urology'] }))).rejects.toThrow('predefined list');
    const missingParent = edit(initial, { editorial_division: ['Pediatrics'], editorial_section: ['Medicine / Cardiology'] });
    await expect(save(initial, missingParent)).rejects.toThrow('Select the division');
    await expect(save(missingParent, missingParent)).resolves.toContain('Medicine / Cardiology');

    const placed = edit(missingParent, { editorial_division: ['Medicine', 'Pediatrics'] });
    await expect(save(initial, placed)).resolves.toContain('Medicine / Cardiology');
    await expect(save(placed, missingParent)).rejects.toThrow('Select the division');
  });

  it('rejects new review assignments for authors or users lacking the relevant role', async () => {
    await expect(save(initial, edit(initial, { assigned_reviewers: ['user_kk'] }))).rejects.toThrow('required review role');
    await expect(save(initial, edit(initial, { assigned_student_reviewers: ['user_sira'] }))).rejects.toThrow('Authors cannot be assigned');
    const unassigned = edit(initial, { assigned_reviewers: [] });
    const assigned = await save(unassigned, edit(unassigned, { assigned_reviewers: ['user_prof'] }));
    expect(matter(assigned).data).toMatchObject({ assigned_reviewers: ['user_prof'], reviewers: [] });
  });

  it('requires saved revision identity and constrains write paths', () => {
    expect(() => assertExpectedRevision('sha1', 'sha2')).toThrow('Reload');
    expect(() => assertExpectedRevision(null, undefined)).toThrow('Reload');
    expect(() => assertExpectedRevision(null, null)).not.toThrow();
    expect(() => assertArticlePath('editorial/bacteria-123.md')).not.toThrow();
    expect(() => assertArticlePath('editorial/../guidelines/test.md')).toThrow('Invalid');
    expect(() => assertArticlePath('articles/bacteria.md')).toThrow('Invalid');
  });
});
