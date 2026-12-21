import { editorialFolderValues } from './editorial-folders';
import { editorialDivisions, editorialSectionDivisions } from './editorial-taxonomy';

export const editorTitles = [
  ['editor_in_chief', 'Editor-in-chief'],
  ['division_editor', 'Division editor'],
  ['section_editor', 'Section editor'],
] as const;

type EditorialScope = { divisions: string[]; sections: string[] };

export interface EditorialActor {
  userId: string;
  roles: string[];
  scope?: EditorialScope;
}

const isScopedEditorRole = (role: string) => role === 'division_editor' || role === 'section_editor';

export const isScopedEditor = (roles: string[]) => roles.some(isScopedEditorRole);

export const canOverrideEditorialStage = (roles: string[]) =>
  roles.includes('admin') || roles.includes('editor_in_chief');

export const canManageLibraryRedirects = canOverrideEditorialStage;

export const isUnrestrictedEditor = (roles: string[]) =>
  canOverrideEditorialStage(roles) ||
  (roles.includes('editor') && !isScopedEditor(roles));

export const isEditorialRole = (role: string) =>
  isScopedEditorRole(role) ||
  ['admin', 'editor', 'editor_in_chief', 'author', 'student_reviewer', 'reviewer'].includes(role);

export const rolesFromMetadata = (metadata: { roles?: unknown } | null | undefined): string[] =>
  Array.isArray(metadata?.roles) ? metadata.roles.filter((role): role is string => typeof role === 'string') : [];

export function editorialActor(userId: string, metadata: {
  roles?: unknown;
  editorialDivisions?: unknown;
  editorialSections?: unknown;
}): EditorialActor {
  const roles = rolesFromMetadata(metadata);
  if (!isScopedEditor(roles)) return { userId, roles };
  return {
    userId,
    roles,
    scope: {
      divisions: editorialFolderValues(metadata.editorialDivisions),
      sections: editorialFolderValues(metadata.editorialSections),
    },
  };
}

function matchesLabels(value: unknown, labels: string[] | undefined) {
  return Boolean(labels?.length && editorialFolderValues(value).some(label =>
    labels.some(allowed => label.toLowerCase() === allowed.toLowerCase())));
}

export function canEditEditorialMetadata(data: { editorial_division?: unknown; editorial_section?: unknown }, actor: EditorialActor) {
  return isUnrestrictedEditor(actor.roles)
    || (actor.roles.includes('division_editor') && matchesLabels(data.editorial_division, actor.scope?.divisions))
    || (actor.roles.includes('section_editor') && matchesLabels(data.editorial_section, actor.scope?.sections));
}

export function newEditorialArticleLabels(actor: EditorialActor): { editorial_division?: string[]; editorial_section?: string[] } | null {
  if (isUnrestrictedEditor(actor.roles)) return {};

  if (actor.roles.includes('section_editor')) {
    for (const [section, division] of editorialSectionDivisions) {
      if (matchesLabels(section, actor.scope?.sections)) return { editorial_division: [division], editorial_section: [section] };
    }
  }
  if (actor.roles.includes('division_editor')) {
    for (const division of editorialDivisions.keys()) {
      if (matchesLabels(division, actor.scope?.divisions)) return { editorial_division: [division] };
    }
  }
  return actor.roles.includes('author') ? {} : null;
}

export const editorialUserId = /^user_[A-Za-z0-9]{1,100}$/;
export const assignmentRoles = ['author', 'student_reviewer', 'reviewer'] as const;
export const editorialAssignmentFields = ['active_author', 'assigned_editor', 'assigned_student_reviewers', 'assigned_reviewers'] as const;
export const editorialCreditFields = ['authors', 'editors'] as const;

export function assignmentRoleMask(roles: readonly string[]) {
  return assignmentRoles.reduce((mask, role, index) => roles.includes(role) ? mask | (1 << index) : mask, 0);
}

export function names(value: unknown): string[] {
  if (value == null || value === '') return [];
  const list = typeof value === 'string' ? value.split(',').map(name => name.trim()) : value;
  if (!Array.isArray(list) || list.some(name => typeof name !== 'string' || !editorialUserId.test(name))) {
    throw new Error('Credits and assignments must contain valid ThaiOML user IDs.');
  }
  return [...new Set<string>(list)];
}

export function name(value: unknown): string {
  const list = names(value);
  if (list.length > 1) throw new Error('This assignment requires a single Clerk user ID.');
  return list[0] || '';
}

export function canAccessEditorialMetadata(data: Record<string, unknown>, actor: EditorialActor) {
  if (canEditEditorialMetadata(data, actor)) return true;
  const userId = actor.userId;
  return (actor.roles.includes('author') && name(data.active_author) === userId)
    || (actor.roles.includes('student_reviewer') && names(data.assigned_student_reviewers).includes(userId))
    || (actor.roles.includes('reviewer') && names(data.assigned_reviewers).includes(userId));
}

export function editorialRoleFlags(roles: string[]) {
  if (!roles.some(isEditorialRole)) return null;
  const isAdmin = roles.includes('admin');
  return {
    isAdmin,
    isEditor: isUnrestrictedEditor(roles) || isScopedEditor(roles),
    isAuthor: roles.includes('author'),
    isReviewer: roles.includes('reviewer'),
    isStudentReviewer: roles.includes('student_reviewer'),
  };
}
