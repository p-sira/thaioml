import { useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react';
import { ARTICLE_STATUSES, EDITORIAL_DISPLAY_SIZE } from '@/lib/editorial';
import { ALL_ARTICLES, UNCATEGORIZED } from '@/lib/editorial-folders';
import { MAX_EDITORIAL_QUERY_LENGTH } from '@/lib/editorial-search';

const defaultView = {
  searchQuery: '', statusFilter: 'all', activeTab: 'active' as 'active' | 'archived' | 'missing',
  folderId: ALL_ARTICLES, visibleCount: EDITORIAL_DISPLAY_SIZE,
};
type DashboardView = typeof defaultView;
const key = (viewer: string) => `thaioml.studio.view.${viewer}`;
const subscribe = () => () => {};

function read(key: string) {
  try { return window.sessionStorage.getItem(key) ?? ''; } catch { return ''; }
}

function write(key: string, value: string) {
  try { window.sessionStorage.setItem(key, value); } catch { /* Storage is optional. */ }
}

function parseView(raw: string): DashboardView {
  try {
    const value = JSON.parse(raw);
    return {
      searchQuery: typeof value.searchQuery === 'string' ? value.searchQuery.slice(0, MAX_EDITORIAL_QUERY_LENGTH) : '',
      statusFilter: ARTICLE_STATUSES.some(([status]) => status === value.statusFilter) ? value.statusFilter : 'all',
      activeTab: value.activeTab === 'archived' || value.activeTab === 'missing' ? value.activeTab : 'active',
      folderId: typeof value.folderId === 'string' && (value.folderId === UNCATEGORIZED || value.folderId.startsWith(`${ALL_ARTICLES}/`)) ? value.folderId : ALL_ARTICLES,
      visibleCount: Number.isSafeInteger(value.visibleCount) && value.visibleCount >= EDITORIAL_DISPLAY_SIZE ? value.visibleCount : EDITORIAL_DISPLAY_SIZE,
    };
  } catch { return defaultView; }
}

export function useDashboardView(viewer: string) {
  const storageKey = key(viewer);
  // The server and hydration render use the same defaults. Browser storage is
  // read once React can safely reconcile the client snapshot.
  const raw = useSyncExternalStore(subscribe, () => read(storageKey), () => '');
  const saved = useMemo(() => parseView(raw), [raw]);
  const [override, setOverride] = useState<DashboardView>();
  const view = override ?? saved;
  const update = useCallback((changes: Partial<DashboardView>) => {
    const next = { ...view, ...changes };
    setOverride(next);
    write(storageKey, JSON.stringify(next));
  }, [view, storageKey]);
  function prepareResume() {
    const snapshot = JSON.stringify(view);
    write(storageKey, snapshot);
    return read(storageKey) === snapshot;
  }
  return [view, update, prepareResume] as const;
}

export function useDashboardScroll(viewer: string, ready: boolean, needsMore: boolean, restoreCards: boolean, loadMore?: () => void) {
  const pending = useRef<number | null>(null);
  const storageKey = `${key(viewer)}.scroll`;

  useEffect(() => {
    const restore = () => {
      const y = Number(read(storageKey));
      pending.current = Number.isFinite(y) && y > 0 ? y : null;
    };
    restore();
    const save = () => {
      if (pending.current === null) write(storageKey, String(window.scrollY));
    };
    const onPageShow = (event: PageTransitionEvent) => { if (event.persisted) restore(); };
    window.addEventListener('scroll', save, { passive: true });
    window.addEventListener('pagehide', save);
    window.addEventListener('pageshow', onPageShow);
    return () => {
      window.removeEventListener('scroll', save);
      window.removeEventListener('pagehide', save);
      window.removeEventListener('pageshow', onPageShow);
    };
  }, [storageKey]);

  useEffect(() => {
    if (!ready) return;
    if (needsMore && (restoreCards || pending.current !== null)) {
      loadMore?.();
      return;
    }
    if (pending.current === null) return;
    const y = pending.current;
    pending.current = null;
    window.scrollTo({ top: y, behavior: 'instant' });
  }, [ready, needsMore, restoreCards, loadMore]);
}
