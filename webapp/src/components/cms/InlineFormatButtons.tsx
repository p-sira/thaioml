import { Bold, Italic } from 'lucide-react';
import { ariaShortcut, shortcutLabel } from './editor-shortcuts';

export default function InlineFormatButtons({ onBold, onItalic, bold, italic, appleShortcuts }: {
  onBold: () => void;
  onItalic: () => void;
  bold?: boolean;
  italic?: boolean;
  appleShortcuts?: boolean;
}) {
  return (
    <>
      <button type="button" title={appleShortcuts === undefined ? "Bold" : `Bold (${shortcutLabel("B", appleShortcuts)})`}
        aria-keyshortcuts={appleShortcuts === undefined ? undefined : ariaShortcut("B", appleShortcuts)} aria-label="Bold" aria-pressed={bold}
        className="rounded p-1.5 text-foreground-muted hover:bg-border/60 hover:text-foreground aria-pressed:bg-border aria-pressed:text-foreground-strong"
        onMouseDown={event => event.preventDefault()} onClick={onBold}>
        <Bold className="h-4 w-4" />
      </button>
      <button type="button" title={appleShortcuts === undefined ? "Italic" : `Italic (${shortcutLabel("I", appleShortcuts)})`}
        aria-keyshortcuts={appleShortcuts === undefined ? undefined : ariaShortcut("I", appleShortcuts)} aria-label="Italic" aria-pressed={italic}
        className="rounded p-1.5 text-foreground-muted hover:bg-border/60 hover:text-foreground aria-pressed:bg-border aria-pressed:text-foreground-strong"
        onMouseDown={event => event.preventDefault()} onClick={onItalic}>
        <Italic className="h-4 w-4" />
      </button>
    </>
  );
}
