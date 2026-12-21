'use client';

import { useEffect, useEffectEvent, useRef, useState } from 'react';
import { contentEvent, liveStudioBuild, reloadEvent, sameStudioApp } from '@/lib/studio-version';

type Props = {
  dashboard?: boolean;
  busy?: boolean;
  dirty?: boolean;
  hold?: boolean;
  backupFailed?: boolean;
  verifyBackup?: () => boolean;
  prepareResume?: () => boolean;
  onResumeFailure?: () => void;
  download?: () => void;
};

export default function StudioReload({ dashboard, busy, dirty, hold, backupFailed, verifyBackup, prepareResume, onResumeFailure, download }: Props) {
  const [stale, setStale] = useState(false);
  const [missing, setMissing] = useState(false);
  const [pending, setPending] = useState(false);
  const [resumeFailed, setResumeFailed] = useState(false);
  function reportFailure() {
    setResumeFailed(true);
    onResumeFailure?.();
  }
  const lastActivity = useRef(0);
  const composing = useRef(false);
  const autoReload = useEffectEvent(() => {
    const idle = Date.now() - lastActivity.current >= 15_000;
    if (busy || hold || resumeFailed || backupFailed || composing.current || document.hidden || !navigator.onLine || !idle ||
        document.querySelector('[data-studio-pending]') ||
        [...document.querySelectorAll('[role="dialog"],[role="alertdialog"],dialog[open]')]
          .some(dialog => !prepareResume || !dialog.querySelector('[data-studio-resumable]')) ||
        (!prepareResume && (dirty || document.activeElement !== document.body || lastActivity.current))) return;
    try {
      const key = 'thaioml.studio.lastAutoReload';
      const now = Date.now();
      if (now - Number(sessionStorage.getItem(key)) < 60_000) return;
      if (prepareResume && !prepareResume()) return reportFailure();
      sessionStorage.setItem(key, String(now));
    } catch {
      return reportFailure();
    }
    window.location.reload();
  });

  useEffect(() => {
    let active = true;
    const initial = process.env.NEXT_PUBLIC_STUDIO_BUILD;
    let observed = initial;
    let checking = false;
    let changed = false;
    async function check() {
      if (checking || document.hidden || changed) return;
      checking = true;
      const current = await liveStudioBuild();
      checking = false;
      if (!active || changed || !current || !initial || current === observed) return;
      if (!sameStudioApp(initial, current)) return warn();
      observed = current;
      if (dashboard) window.dispatchEvent(new Event(contentEvent));
    }
    function protect() { lastActivity.current = Date.now(); }
    function startComposition() { composing.current = true; protect(); }
    function endComposition() { composing.current = false; protect(); }
    function warn() { changed = true; setStale(true); }
    const activity = ['pointerdown', 'keydown', 'input', 'change', 'scroll'];
    for (const event of activity) document.addEventListener(event, protect, true);
    document.addEventListener('compositionstart', startComposition, true);
    document.addEventListener('compositionend', endComposition, true);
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
      document.removeEventListener('compositionstart', startComposition, true);
      document.removeEventListener('compositionend', endComposition, true);
      document.removeEventListener('visibilitychange', check);
      window.removeEventListener('online', check);
      window.removeEventListener('pageshow', check);
      window.removeEventListener(reloadEvent, warn);
    };
  }, [dashboard]);

  useEffect(() => {
    if (!stale) return;
    const timer = window.setInterval(() => autoReload(), 1000);
    return () => clearInterval(timer);
  }, [stale]);

  if (!stale || busy) return null;
  const unsafe = dirty && (backupFailed || missing);
  function reload() {
    if (composing.current || document.querySelector('[data-studio-pending]')) {
      setPending(true);
      return;
    }
    if (dirty && !verifyBackup?.()) {
      setMissing(true);
      return;
    }
    if (prepareResume && !prepareResume() && !resumeFailed) {
      return reportFailure();
    }
    window.location.reload();
  }

  return <div role="status" className="shrink-0 border-b border-border bg-surface px-3 py-2 text-sm">
    {unsafe ? 'Your edits could not be backed up. Download a copy before reloading the tab.'
      : hold || pending ? 'Finish or copy any pending changes before reloading the tab.'
      : dashboard && resumeFailed ? 'Studio could not preserve this view. Copy your search and any new article title before reloading.'
      : resumeFailed ? 'Studio could not prepare an automatic reload. Copy any pending input and use Reload the tab. Unsaved article edits can be recovered from Browser drafts.'
      : prepareResume ? 'Studio has updated. Pause for 15 seconds to reload automatically and resume your work.'
      : 'Reload the tab to use the latest changes.'}
    {unsafe && download && <button type="button" className="ml-3 underline" onClick={download}>Download Markdown</button>}
    {!unsafe && !hold && <button type="button" className="ml-3 font-medium underline" onClick={reload}>Reload the tab</button>}
  </div>;
}
