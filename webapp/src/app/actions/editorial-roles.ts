'use server';

import { clerkClient, currentUser } from '@clerk/nextjs/server';
import { getUserRoles } from '@/lib/auth';
import { editorialFolderValues } from '@/lib/editorial-folders';
import { canAssignEditorialRole, canManageEditorialUsers, editorialSectionsInputLimit, isAssignableEditorialRole } from '@/lib/editorial-roles';

const userId = /^user_[a-zA-Z0-9]{1,100}$/;

export async function assignEditorialRoles(targetUserId: string, requestedRoles: unknown): Promise<{ error: string | null; roles?: string[] }> {
  try {
    const actor = await currentUser();
    const actorRoles = actor ? getUserRoles(actor) : [];
    if (!actor || !canManageEditorialUsers(actorRoles)) {
      return { error: 'Division editor or higher access is required.' };
    }
    if (typeof targetUserId !== 'string' || !userId.test(targetUserId)) {
      return { error: 'Invalid user ID.' };
    }
    if (!Array.isArray(requestedRoles) || requestedRoles.length === 0 || requestedRoles.length > 3 || !requestedRoles.every(isAssignableEditorialRole)) {
      return { error: 'Select one or more valid editorial roles.' };
    }
    if (!requestedRoles.every(role => canAssignEditorialRole(actorRoles, role))) {
      return { error: 'You do not have permission to assign all selected roles.' };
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

export async function assignEditorialSections(targetUserId: string, labels: unknown): Promise<{ error: string | null; sections?: string[] }> {
  try {
    const actor = await currentUser();
    if (!actor || !canManageEditorialUsers(getUserRoles(actor))) {
      return { error: 'Division editor or higher access is required.' };
    }
    if (typeof targetUserId !== 'string' || !userId.test(targetUserId)) {
      return { error: 'Invalid user ID.' };
    }
    if (actor.id === targetUserId) {
      return { error: 'Another eligible editor must assign your editorial sections.' };
    }
    if (typeof labels !== 'string' || labels.length > editorialSectionsInputLimit || /[\p{Cc}\p{Cf}]/u.test(labels)) {
      return { error: 'Enter valid section labels separated by commas.' };
    }
    const requested = editorialFolderValues(labels);
    if (!requested.length) return { error: 'Enter at least one section label.' };

    const client = await clerkClient();
    const target = await client.users.getUser(targetUserId);
    if (!target.username || !getUserRoles(target).includes('section_editor')) {
      return { error: 'Choose a section editor with a username.' };
    }
    const existing = editorialFolderValues(target.publicMetadata.editorialSections);
    const sections = editorialFolderValues([...existing, ...requested]);
    if (sections.length === existing.length) return { error: null, sections: existing };

    const updated = await client.users.updateUserMetadata(target.id, { publicMetadata: { editorialSections: sections } });
    return { error: null, sections: editorialFolderValues(updated.publicMetadata.editorialSections) };
  } catch {
    return { error: 'Could not assign sections. Please try again.' };
  }
}
