import { isUnrestrictedEditor } from './editorial-access';

export const assignableEditorialRoles = [
  ['author', 'Author'],
  ['student_reviewer', 'Student reviewer'],
  ['reviewer', 'Medical reviewer'],
] as const;

export type AssignableEditorialRole = typeof assignableEditorialRoles[number][0];

export function isAssignableEditorialRole(role: unknown): role is AssignableEditorialRole {
  return assignableEditorialRoles.some(([value]) => value === role);
}

export function canManageEditorialUsers(roles: string[]) {
  return roles.includes('division_editor') || isUnrestrictedEditor(roles);
}

export function canAssignEditorialRole(roles: string[], role: AssignableEditorialRole) {
  return role === 'reviewer' ? canManageEditorialUsers(roles) : isUnrestrictedEditor(roles);
}

export const editorialSectionsInputLimit = 2000;
