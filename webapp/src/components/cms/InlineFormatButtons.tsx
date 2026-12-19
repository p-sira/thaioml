import { Bold, Italic } from 'lucide-react';

export default function InlineFormatButtons({ onBold, onItalic, bold, italic, showShortcuts }: {
  onBold: () => void;
  onItalic: () => void;
  bold?: boolean;
  italic?: boolean;
  showShortcuts?: boolean;
}) {
  return (
    <>
      <button type="button" title={showShortcuts ? "Bold (Ctrl+B)" : "Bold"} aria-label="Bold" aria-pressed={bold}
        className="rounded p-1.5 text-foreground-muted hover:bg-border/60 hover:text-foreground aria-pressed:bg-border aria-pressed:text-foreground-strong"
        onMouseDown={event => event.preventDefault()} onClick={onBold}>
        <Bold className="h-4 w-4" />
      </button>
      <button type="button" title={showShortcuts ? "Italic (Ctrl+I)" : "Italic"} aria-label="Italic" aria-pressed={italic}
        className="rounded p-1.5 text-foreground-muted hover:bg-border/60 hover:text-foreground aria-pressed:bg-border aria-pressed:text-foreground-strong"
        onMouseDown={event => event.preventDefault()} onClick={onItalic}>
        <Italic className="h-4 w-4" />
      </button>
    </>
  );
}
