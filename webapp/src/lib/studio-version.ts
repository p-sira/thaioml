// Next passes plain-text HTTP errors back to the Server Action caller.
export const reloadMessage = 'Reload the tab before trying again. This request made no changes.';
export const reloadEvent = 'studio:reload-required';

export function studioHeaders(): Record<string, string> {
  const id = process.env.NEXT_PUBLIC_STUDIO_BUILD;
  return id ? { 'x-deployment-id': id } : {};
}

export const contentEvent = 'studio:content-changed';

// Only the production workflow establishes this identity. Legacy and local
// builds still require an exact deployment match.
export function sameStudioApp(first: string, second: string) {
  const format = /^s1-([a-f0-9]{64})-\d+-\d+$/;
  const app = format.exec(first)?.[1];
  return Boolean(app && app === format.exec(second)?.[1]);
}

export async function liveStudioBuild() {
  const id = process.env.NEXT_PUBLIC_STUDIO_BUILD;
  if (!id) return;
  try {
    const response = await fetch('/api/studio/version', {
      method: 'HEAD', cache: 'no-store', signal: AbortSignal.timeout(5000),
    });
    if (response.ok) return response.headers.get('x-nextjs-deployment-id');
  } catch {
    // A failed probe isn't evidence of a deployment. The Worker checks the write itself.
  }
}

// Server Action IDs can change even when the application source is identical.
export async function studioChanged() {
  const current = await liveStudioBuild();
  return Boolean(current && current !== process.env.NEXT_PUBLIC_STUDIO_BUILD);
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
