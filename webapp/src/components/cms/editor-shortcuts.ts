import { useSyncExternalStore } from 'react';

export const linkShortcut = 'K';
export const commentShortcut = 'Alt+M';
export const saveShortcut = 'S';

const subscribe = () => () => {};
const isApplePlatform = () => /Mac|iPhone|iPad|iPod/.test(navigator.platform);
const serverPlatform = () => false;

export function useAppleShortcuts() {
  return useSyncExternalStore(subscribe, isApplePlatform, serverPlatform);
}

export function shortcutLabel(keys: string, apple: boolean) {
  return apple ? `⌘+${keys.replace('Alt+', 'Option+')}` : `Ctrl+${keys}`;
}

export function ariaShortcut(keys: string, apple?: boolean) {
  if (apple === undefined) return `Control+${keys} Meta+${keys}`;
  return `${apple ? 'Meta' : 'Control'}+${keys}`;
}
