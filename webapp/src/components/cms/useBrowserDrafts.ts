import { useLayoutEffect, useRef, useState } from 'react';
import { stringifyArticleDocument } from '@/lib/article-document';

interface Draft {
  baseSha: string | null;
  body: string;
  metadata: string;
  updatedAt: number;
}

export interface BrowserDraft extends Draft {
  key: string;
  value: string;
}

function readDrafts(prefix: string | null): BrowserDraft[] {
  if (!prefix || typeof window === 'undefined') return [];
  const drafts: BrowserDraft[] = [];
  try {
    const storage = window.localStorage;
    for (let i = 0; i < storage.length; i++) {
      const key = storage.key(i);
      if (!key?.startsWith(prefix)) continue;
      const value = storage.getItem(key);
      if (!value) continue;
      try {
        const draft: Draft = JSON.parse(value);
        if (draft && (draft.baseSha === null || typeof draft.baseSha === 'string') &&
          typeof draft.body === 'string' && typeof draft.metadata === 'string' &&
          typeof draft.updatedAt === 'number' && !Number.isNaN(new Date(draft.updatedAt).getTime())) {
          drafts.push({ ...draft, key, value });
        }
      } catch {
        // Ignore a damaged browser record and keep any other drafts available.
      }
    }
  } catch {
    return [];
  }
  return drafts.sort((a, b) => b.updatedAt - a.updatedAt);
}

function removeUnchanged(draft: BrowserDraft) {
  const storage = window.localStorage;
  if (storage.getItem(draft.key) === draft.value) storage.removeItem(draft.key);
}

export function useBrowserDrafts(userId: string | null, path: string, baseSha: string | null,
  body: string, frontmatter: Record<string, unknown>, comments: unknown[], dirty: boolean,
) {
  const prefix = userId ? `thaioml.studio.draft.${encodeURIComponent(userId)}.${encodeURIComponent(path)}.` : null;
  const [drafts, setDrafts] = useState(() => readDrafts(prefix));
  const [backupFailed, setBackupFailed] = useState(false);
  const activeKey = useRef<string | null>(null);
  const activeValue = useRef<string | null>(null);
  const restoredFrom = useRef<BrowserDraft | null>(null);

  function clearActive() {
    if (activeKey.current) window.localStorage.removeItem(activeKey.current);
    activeKey.current = null;
    activeValue.current = null;
  }

  // Persist the committed edit before the browser can paint or handle a reload.
  useLayoutEffect(() => {
    activeValue.current = null;
    if (!prefix) return;
    let failed = false;
    try {
      if (dirty) {
        activeKey.current ??= prefix + crypto.randomUUID();
        // Keep the raw body separately so even Markdown that fails validation
        // can be recovered. Serialize metadata as YAML to preserve its types.
        const metadata = stringifyArticleDocument('', { ...frontmatter, comments });
        const draft: Draft = { baseSha, body, metadata, updatedAt: Date.now() };
        const value = JSON.stringify(draft);
        window.localStorage.setItem(activeKey.current, value);
        activeValue.current = value;
      } else {
        clearActive();
      }
      if (restoredFrom.current) removeUnchanged(restoredFrom.current);
      restoredFrom.current = null;
    } catch {
      failed = true;
    }
    let active = true;
    queueMicrotask(() => { if (active) setBackupFailed(failed); });
    return () => { active = false; };
  }, [prefix, dirty, baseSha, body, frontmatter, comments]);

  function markRestored(draft: BrowserDraft) {
    restoredFrom.current = draft;
    setDrafts(previous => previous.filter(entry => entry.key !== draft.key));
  }

  function discard(draft: BrowserDraft) {
    try {
      removeUnchanged(draft);
      setDrafts(previous => previous.filter(entry => entry.key !== draft.key));
    } catch {
      setBackupFailed(true);
    }
  }

  function saved() {
    try {
      clearActive();
    } catch {
      setBackupFailed(true);
    }
  }

  function verifyBackup() {
    try {
      return !!activeKey.current && !!activeValue.current &&
        window.localStorage.getItem(activeKey.current) === activeValue.current;
    } catch {
      return false;
    }
  }

  return { drafts, verifyBackup, backupFailed, markRestored, discard, saved };
}
