import { editorTitles, isUnrestrictedEditor } from './editorial-access';

export const assignableEditorialRoles = [
  ['author', 'Author'],
  ['student_reviewer', 'Student reviewer'],
  ['reviewer', 'Medical reviewer'],
] as const;

const roleLabels = new Map<string, string>([
  ...editorTitles,
  ...assignableEditorialRoles,
  ['admin', 'Administrator'],
  ['editor', 'Editor'],
]);

export function editorialRoleLabel(role: string) {
  const label = roleLabels.get(role);
  if (label) return label;
  const words = role.replace(/_+/g, ' ').trim();
  return words.charAt(0).toUpperCase() + words.slice(1);
}

export type AssignableEditorialRole = typeof assignableEditorialRoles[number][0];

export function isAssignableEditorialRole(role: unknown): role is AssignableEditorialRole {
  return assignableEditorialRoles.some(([value]) => value === role);
}

export function canManageEditorialUsers(roles: string[]) {
  return roles.includes('division_editor') || isUnrestrictedEditor(roles);
}

export function canAssignEditorialRole(roles: string[], role: AssignableEditorialRole, isSelf: boolean) {
  if (role === 'reviewer' || (role === 'student_reviewer' && isSelf)) {
    return canManageEditorialUsers(roles);
  }
  return isUnrestrictedEditor(roles);
}

export const editorialSectionsInputLimit = 2000;
