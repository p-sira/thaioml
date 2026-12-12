'use client';

import { useEffect, useSyncExternalStore } from 'react';
import { isEditorialDraftPath } from '@/lib/editorial-index';

const historySize = 5;
const storageKey = (userId: string) => `thaioml.studio.history.${userId}`;

function readHistory(userId: string) {
  try {
    return window.localStorage.getItem(storageKey(userId)) ?? '';
  } catch {
    return '';
  }
}

function pathsFromHistory(value: string): string[] {
  if (!value) return [];
  try {
    const paths: unknown = JSON.parse(value);
    if (!Array.isArray(paths)) return [];
    return [...new Set(paths.filter(path => typeof path === 'string' && isEditorialDraftPath(path)))].slice(0, historySize);
  } catch {
    return [];
  }
}

function subscribe(listener: () => void) {
  window.addEventListener('storage', listener);
  return () => window.removeEventListener('storage', listener);
}

export function useRecentArticlePaths(userId?: string) {
  const value = useSyncExternalStore(subscribe, () => userId ? readHistory(userId) : '', () => '');
  return pathsFromHistory(value);
}

export function RecordStudioVisit({ userId, path }: { userId: string; path: string }) {
  useEffect(() => {
    if (!isEditorialDraftPath(path)) return;
    const key = storageKey(userId);
    const previous = readHistory(userId);
    const paths = pathsFromHistory(previous);
    const value = JSON.stringify([path, ...paths.filter(candidate => candidate !== path)].slice(0, historySize));
    if (value === previous) return;
    try {
      window.localStorage.setItem(key, value);
      window.dispatchEvent(new StorageEvent('storage', { key }));
    } catch {
      // Studio still works when storage is unavailable.
    }
  }, [userId, path]);
  return null;
}
