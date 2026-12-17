import { useEffect } from 'react';

const warmupInterval = 10 * 60_000;
const idleAfter = 5 * 60_000;
const storageKey = 'thaioml.snomed.last-request';
const activityEvents = ['pointerdown', 'keydown', 'input', 'scroll'] as const;
let lastRequest = 0;

function lastRequestTime() {
  try {
    const stored = Number(localStorage.getItem(storageKey));
    if (Number.isFinite(stored) && stored <= Date.now()) {
      lastRequest = Math.max(lastRequest, stored);
    }
  } catch {
    // Keep the cooldown in memory when storage is unavailable.
  }
  return lastRequest;
}

export function markSnomedRequest() {
  lastRequest = Date.now();
  try {
    localStorage.setItem(storageKey, String(lastRequest));
  } catch {
    // The cooldown still applies in this tab.
  }
}

export function useSnomedWarmup(enabled: boolean) {
  useEffect(() => {
    if (!enabled || typeof fetch !== 'function') return;

    let lastActivity = Date.now();
    let timer: number | undefined;

    function check() {
      window.clearTimeout(timer);
      timer = undefined;
      const now = Date.now();
      if (document.visibilityState !== 'visible' || now - lastActivity >= idleAfter) return;

      const next = lastRequestTime() + warmupInterval;
      if (next > now) {
        timer = window.setTimeout(check, next - now);
        return;
      }

      // Record the attempt before sending so other tabs can reuse the cooldown.
      markSnomedRequest();
      void fetch('/api/studio/snomed-warmup', { method: 'POST' }).catch(() => {});
      timer = window.setTimeout(check, warmupInterval);
    }

    function onActivity() {
      lastActivity = Date.now();
      if (timer === undefined) check();
    }

    function onVisibilityChange() {
      if (document.visibilityState === 'visible') lastActivity = Date.now();
      check();
    }

    for (const event of activityEvents) window.addEventListener(event, onActivity, { passive: true });
    document.addEventListener('visibilitychange', onVisibilityChange);
    check();

    return () => {
      window.clearTimeout(timer);
      for (const event of activityEvents) window.removeEventListener(event, onActivity);
      document.removeEventListener('visibilitychange', onVisibilityChange);
    };
  }, [enabled]);
}
