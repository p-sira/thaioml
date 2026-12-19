import { useEffect } from 'react';

const warmupInterval = 10 * 60_000;
const retryDelay = 30_000;
const idleAfter = 5 * 60_000;
const storageKey = 'thaioml.snomed.last-request';
const activityEvents = ['pointerdown', 'keydown', 'input', 'scroll'] as const;
let lastRequest = 0;
let pendingWarmup: Promise<number> | undefined;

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

async function requestWarmup() {
  try {
    const response = await fetch('/api/studio/snomed-warmup', {
      method: 'POST',
      signal: AbortSignal.timeout?.(60_000),
    });
    if (response.status === 204) markSnomedRequest();
    return response.status;
  } catch {
    return 503;
  }
}

export function useSnomedWarmup(enabled: boolean) {
  useEffect(() => {
    if (!enabled || typeof fetch !== 'function') return;

    let lastActivity = Date.now();
    let timer: number | undefined;
    let retryAt = 0;
    let waiting = false;
    let stopped = false;

    function check() {
      window.clearTimeout(timer);
      timer = undefined;
      if (waiting || stopped) return;
      const now = Date.now();
      if (document.visibilityState !== 'visible' || now - lastActivity >= idleAfter) return;

      const next = Math.max(lastRequestTime() + warmupInterval, retryAt);
      if (next > now) {
        timer = window.setTimeout(check, next - now);
        return;
      }

      waiting = true;
      pendingWarmup ??= requestWarmup().finally(() => {
        pendingWarmup = undefined;
      });
      void pendingWarmup.then((status) => {
        waiting = false;
        if (status === 429 || status >= 500) {
          retryAt = Date.now() + retryDelay;
        } else if (status !== 204) {
          stopped = true;
        }
        check();
      });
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
      stopped = true;
      window.clearTimeout(timer);
      for (const event of activityEvents) window.removeEventListener(event, onActivity);
      document.removeEventListener('visibilitychange', onVisibilityChange);
    };
  }, [enabled]);
}
