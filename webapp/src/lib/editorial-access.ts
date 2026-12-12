export interface EditorialActor {
  username: string;
  roles: string[];
}

export const isEditorialRole = (role: string) =>
  ['admin', 'editor', 'author', 'student_reviewer', 'reviewer'].includes(role);

export const rolesFromMetadata = (metadata: { roles?: unknown } | null | undefined): string[] =>
  Array.isArray(metadata?.roles) ? metadata.roles.filter((role): role is string => typeof role === 'string') : [];

export const editorialUsername = /^(?!\.{1,2}$)[A-Za-z0-9_.-]{1,100}$/;
export const assignmentRoles = ['author', 'student_reviewer', 'reviewer'] as const;

export function assignmentRoleMask(roles: readonly string[]) {
  return assignmentRoles.reduce((mask, role, index) => roles.includes(role) ? mask | (1 << index) : mask, 0);
}

export function names(value: unknown): string[] {
  if (value == null || value === '') return [];
  const list = typeof value === 'string' ? value.split(',').map(name => name.trim()) : value;
  if (!Array.isArray(list) || list.some(name => typeof name !== 'string' || !editorialUsername.test(name))) {
    throw new Error('Credits and assignments must contain valid ThaiOML usernames.');
  }
  return [...new Set(list.map(name => name.toLowerCase()))];
}

export function name(value: unknown): string {
  const list = names(value);
  if (list.length > 1) throw new Error('This assignment requires a single username.');
  return list[0] || '';
}

export function canAccessEditorialMetadata(data: Record<string, unknown>, actor: EditorialActor) {
  if (actor.roles.some(role => role === 'admin' || role === 'editor')) return true;
  const username = actor.username.toLowerCase();
  return (actor.roles.includes('author') && name(data.active_author) === username)
    || (actor.roles.includes('student_reviewer') && names(data.assigned_student_reviewers).includes(username))
    || (actor.roles.includes('reviewer') && names(data.assigned_reviewers).includes(username));
}

export function editorialRoleFlags(roles: string[]) {
  if (!roles.some(isEditorialRole)) return null;
  const isAdmin = roles.includes('admin');
  return {
    isAdmin,
    isEditor: isAdmin || roles.includes('editor'),
    isAuthor: roles.includes('author'),
    isReviewer: roles.includes('reviewer'),
    isStudentReviewer: roles.includes('student_reviewer'),
  };
}
