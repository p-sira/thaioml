'use server';

import { clerkClient, currentUser } from '@clerk/nextjs/server';
import { getUserRoles } from '@/lib/auth';
import { editorialRoleFlags } from '@/lib/editorial-access';
import { isAssignableEditorialRole } from '@/lib/editorial-roles';

export async function assignEditorialRoles(targetUserId: string, requestedRoles: unknown): Promise<{ error: string | null; roles?: string[] }> {
  try {
    const actor = await currentUser();
    if (!actor || !editorialRoleFlags(getUserRoles(actor))?.isEditor) {
      return { error: 'Editor or administrator access is required.' };
    }
    if (typeof targetUserId !== 'string' || !/^user_[a-zA-Z0-9]{1,100}$/.test(targetUserId)) {
      return { error: 'Invalid user ID.' };
    }
    if (!Array.isArray(requestedRoles) || requestedRoles.length === 0 || requestedRoles.length > 3 || !requestedRoles.every(isAssignableEditorialRole)) {
      return { error: 'Select one or more valid editorial roles.' };
    }
    if (actor.id === targetUserId && requestedRoles.some(role => role !== 'author')) {
      return { error: 'Another editor or administrator must assign your review roles.' };
    }

    const client = await clerkClient();
    const target = await client.users.getUser(targetUserId);
    if (!target.username) return { error: 'The account must have a username before assigning editorial roles.' };

    const existing = getUserRoles(target);
    if (requestedRoles.every(role => existing.includes(role))) {
      return { error: null, roles: existing };
    }
    const roles = [...new Set([...existing, ...requestedRoles])];
    const updated = await client.users.updateUserMetadata(target.id, { publicMetadata: { roles } });
    return { error: null, roles: getUserRoles(updated) };
  } catch {
    return { error: 'Could not assign roles. Please try again.' };
  }
}
