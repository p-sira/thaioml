export const assignableEditorialRoles = [
  ['author', 'Author'],
  ['student_reviewer', 'Student reviewer'],
  ['reviewer', 'Reviewer'],
] as const;

export type AssignableEditorialRole = typeof assignableEditorialRoles[number][0];

export function isAssignableEditorialRole(role: unknown): role is AssignableEditorialRole {
  return assignableEditorialRoles.some(([value]) => value === role);
}
