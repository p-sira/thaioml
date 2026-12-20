'use client';

import { useEffect, useEffectEvent, useRef, useState } from 'react';
import { reloadEvent, studioChanged } from '@/lib/studio-version';

type Props = {
  dashboard?: boolean;
  busy?: boolean;
  dirty?: boolean;
  hold?: boolean;
  backupFailed?: boolean;
  verifyBackup?: () => boolean;
  download?: () => void;
};

export default function StudioReload({ dashboard, busy, dirty, hold, backupFailed, verifyBackup, download }: Props) {
  const [stale, setStale] = useState(false);
  const [missing, setMissing] = useState(false);
  const [pending, setPending] = useState(false);
  const lastActivity = useRef(0);
  const autoReload = useEffectEvent(() => {
    const recentlyActive = lastActivity.current && (!dashboard || Date.now() - lastActivity.current < 15_000);
    if (busy || dirty || hold || backupFailed || recentlyActive || document.hidden ||
        document.activeElement !== document.body || document.querySelector('[role="dialog"],[role="alertdialog"],dialog[open],[data-studio-pending]')) return false;
    // During a rollout two edges can briefly disagree. Avoid a reload loop.
    try {
      const key = 'thaioml.studio.lastAutoReload';
      const now = Date.now();
      if (now - Number(sessionStorage.getItem(key)) < 60_000) return false;
      sessionStorage.setItem(key, String(now));
    } catch {
      return false;
    }
    window.location.reload();
    return true;
  });

  useEffect(() => {
    if (stale) return;
    let active = true;
    let checking = false;
    async function check() {
      if (checking || document.hidden) return;
      checking = true;
      const changed = await studioChanged();
      checking = false;
      if (active && changed && !document.hidden && !autoReload()) setStale(true);
    }
    // Child controls can hold unapplied edits outside the article document.
    function protect() { lastActivity.current = Date.now(); }
    function warn() { active = false; setStale(true); }
    const activity = ['pointerdown', 'keydown', 'input', 'scroll', 'compositionstart'];
    for (const event of activity) document.addEventListener(event, protect, true);
    document.addEventListener('visibilitychange', check);
    window.addEventListener('online', check);
    window.addEventListener('pageshow', check);
    window.addEventListener(reloadEvent, warn);
    const timer = window.setInterval(check, 5 * 60_000);
    void check();
    return () => {
      active = false;
      clearInterval(timer);
      for (const event of activity) document.removeEventListener(event, protect, true);
      document.removeEventListener('visibilitychange', check);
      window.removeEventListener('online', check);
      window.removeEventListener('pageshow', check);
      window.removeEventListener(reloadEvent, warn);
    };
  }, [stale]);

  if (!stale || busy) return null;
  const unsafe = dirty && (backupFailed || missing);
  function reload() {
    if (document.querySelector('[data-studio-pending]')) {
      setPending(true);
      return;
    }
    if (dirty && !verifyBackup?.()) {
      setMissing(true);
      return;
    }
    window.location.reload();
  }

  return <div role="status" className="shrink-0 border-b border-border bg-surface px-3 py-2 text-sm">
    {unsafe ? 'Your edits could not be backed up. Download a copy before reloading the tab.'
      : hold || pending ? 'Finish or copy any pending changes before reloading the tab.'
      : dirty ? 'Reload the tab before saving. Choose Restore browser draft to recover your edits.'
      : 'Reload the tab to use the latest changes.'}
    {unsafe && download && <button type="button" className="ml-3 underline" onClick={download}>Download Markdown</button>}
    {!unsafe && !hold && <button type="button" className="ml-3 font-medium underline" onClick={reload}>Reload the tab</button>}
  </div>;
}
