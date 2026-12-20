// Next passes plain-text HTTP errors back to the Server Action caller.
export const reloadMessage = 'Reload the tab before trying again. This request made no changes.';
export const reloadEvent = 'studio:reload-required';

export function studioHeaders(): Record<string, string> {
  const id = process.env.NEXT_PUBLIC_STUDIO_BUILD;
  return id ? { 'x-deployment-id': id } : {};
}

export async function studioChanged() {
  const id = process.env.NEXT_PUBLIC_STUDIO_BUILD;
  if (!id) return false;
  try {
    const response = await fetch('/api/studio/version', {
      method: 'HEAD', cache: 'no-store', signal: AbortSignal.timeout(5000),
    });
    const current = response.ok && response.headers.get('x-nextjs-deployment-id');
    return Boolean(current && current !== id);
  } catch {
    // A failed probe isn't evidence of a deployment. The Worker checks the write itself.
    return false;
  }
}

export function needsReload(error: unknown) {
  return error instanceof Error && error.message === reloadMessage;
}

export function requestStudioReload() {
  window.dispatchEvent(new Event(reloadEvent));
}

export async function checkStudioVersion() {
  if (await studioChanged()) {
    requestStudioReload();
    throw new Error(reloadMessage);
  }
}
