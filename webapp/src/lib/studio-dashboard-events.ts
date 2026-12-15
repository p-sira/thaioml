export function studioDashboardChangeKey(userId: string) {
  return `thaioml.studio.changed.${userId}`;
}

export function notifyStudioDashboardChanged(userId: string) {
  try {
    window.localStorage.setItem(studioDashboardChangeKey(userId), String(Date.now()));
  } catch {
    // Saving remains successful even when browser storage is unavailable.
  }
}
