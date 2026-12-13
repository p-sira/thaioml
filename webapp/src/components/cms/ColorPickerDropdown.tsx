'use client';

import { useState, useRef, useEffect } from 'react';
import type { LucideIcon } from 'lucide-react';
import {
  Highlighter,
  Baseline,
  Check,
  RotateCcw,
  ChevronDown,
} from 'lucide-react';
import { HighlightColor } from './extensions/HighlightMark';
import { TextColor } from './extensions/TextColorMark';

export interface ColorOption<T extends string> {
  id: T;
  label: string;
  swatchClass: string;
}

export const HIGHLIGHT_OPTIONS: ColorOption<HighlightColor>[] = [
  {
    id: 'amber',
    label: 'Yellow / Amber',
    swatchClass: 'bg-amber-400 border-amber-500/40',
  },
  {
    id: 'emerald',
    label: 'Green / Emerald',
    swatchClass: 'bg-emerald-400 border-emerald-500/40',
  },
  {
    id: 'sky',
    label: 'Blue / Sky',
    swatchClass: 'bg-sky-400 border-sky-500/40',
  },
  {
    id: 'purple',
    label: 'Purple',
    swatchClass: 'bg-purple-400 border-purple-500/40',
  },
  {
    id: 'rose',
    label: 'Red / Rose',
    swatchClass: 'bg-rose-400 border-rose-500/40',
  },
  {
    id: 'accent',
    label: 'Theme Accent',
    swatchClass: 'bg-accent border-accent/40',
  },
];

export const TEXT_COLOR_OPTIONS: ColorOption<TextColor>[] = [
  {
    id: 'default',
    label: 'Default',
    swatchClass: 'bg-foreground border-border',
  },
  {
    id: 'muted',
    label: 'Muted Gray',
    swatchClass: 'bg-foreground-muted border-border',
  },
  {
    id: 'accent',
    label: 'Theme Accent',
    swatchClass: 'bg-accent border-accent/40',
  },
  {
    id: 'blue',
    label: 'Blue',
    swatchClass: 'bg-sky-500 border-sky-600/40',
  },
  {
    id: 'green',
    label: 'Green',
    swatchClass: 'bg-emerald-500 border-emerald-600/40',
  },
  {
    id: 'amber',
    label: 'Amber',
    swatchClass: 'bg-amber-500 border-amber-600/40',
  },
  {
    id: 'red',
    label: 'Red',
    swatchClass: 'bg-rose-500 border-rose-600/40',
  },
  {
    id: 'purple',
    label: 'Purple',
    swatchClass: 'bg-purple-500 border-purple-600/40',
  },
];

interface ColorPickerProps<T extends string> {
  currentColor?: string | null;
  onSelect: (color: T) => void;
  onClear: () => void;
  compact?: boolean;
}

function ColorPickerDropdown<T extends string>({
  currentColor,
  onSelect,
  onClear,
  compact = false,
  options,
  defaultColor,
  icon: Icon,
  label,
  clearLabel,
}: ColorPickerProps<T> & {
  options: ColorOption<T>[];
  defaultColor?: T;
  icon: LucideIcon;
  label: string;
  clearLabel: string;
}) {
  const [isOpen, setIsOpen] = useState(false);
  const containerRef = useRef<HTMLDivElement>(null);
  const triggerRef = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    if (!isOpen) return;
    const handleClickOutside = (event: MouseEvent) => {
      if (!containerRef.current?.contains(event.target as Node)) setIsOpen(false);
    };
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        if (containerRef.current?.contains(document.activeElement)) triggerRef.current?.focus();
        setIsOpen(false);
      }
    };
    document.addEventListener('mousedown', handleClickOutside);
    document.addEventListener('keydown', handleKeyDown);
    return () => {
      document.removeEventListener('mousedown', handleClickOutside);
      document.removeEventListener('keydown', handleKeyDown);
    };
  }, [isOpen]);

  const selectedColor = currentColor || defaultColor;
  const activeOption = options.find(option => option.id === selectedColor);
  const active = Boolean(currentColor && currentColor !== defaultColor);

  return (
    <div ref={containerRef} className="relative inline-flex items-center">
      <button
        ref={triggerRef}
        type="button"
        onClick={() => setIsOpen(open => !open)}
        className={`flex items-center gap-0.5 rounded p-1.5 text-xs transition ${active ? 'bg-border text-foreground-strong' : 'text-foreground-muted hover:bg-border/60 hover:text-foreground'}`}
        title={`${label} (Adapts with theme)`}
        aria-label={label}
        aria-expanded={isOpen}
      >
        <Icon className="h-3.5 w-3.5" />
        <span className={`h-2 w-2 rounded-full border border-border/80 ${activeOption?.swatchClass ?? 'bg-transparent'}`} />
        {!compact && <ChevronDown className="h-2.5 w-2.5 opacity-60" />}
      </button>

      {isOpen && (
        <div role="group" aria-label={`${label} options`} className="absolute left-0 top-full z-50 mt-1 w-48 rounded-xl border border-border bg-surface p-2.5 text-foreground shadow-xl animate-in fade-in-0 zoom-in-95 duration-100">
          <div className="mb-2 px-1 text-[11px] font-semibold text-foreground-muted">{label}</div>
          <div className="mb-2 grid grid-cols-4 gap-1.5">
            {options.map(option => {
              const isSelected = selectedColor === option.id;
              return (
                <button
                  key={option.id}
                  type="button"
                  onClick={() => {
                    onSelect(option.id);
                    setIsOpen(false);
                  }}
                  className={`relative flex aspect-square items-center justify-center rounded-lg border transition ${isSelected ? 'border-accent bg-background ring-2 ring-accent/20' : 'border-border/60 hover:border-border hover:bg-background/60'}`}
                  title={option.label}
                  aria-label={option.label}
                  aria-pressed={isSelected}
                >
                  <span aria-hidden="true" className={`flex h-5 w-5 items-center justify-center rounded-full border text-xs font-semibold leading-none text-background shadow-2xs ${option.swatchClass}`}>
                    {option.id === 'accent' ? 'a' : null}
                  </span>
                  {isSelected && <Check aria-hidden="true" className="absolute right-0.5 top-0.5 h-2.5 w-2.5 text-accent" />}
                </button>
              );
            })}
          </div>
          <button
            type="button"
            onClick={() => {
              onClear();
              setIsOpen(false);
            }}
            className="flex w-full items-center justify-center gap-1.5 rounded-md px-2 py-1 text-[11px] font-medium text-foreground-muted transition hover:bg-border/60 hover:text-foreground"
          >
            <RotateCcw className="h-3 w-3" />
            <span>{clearLabel}</span>
          </button>
        </div>
      )}
    </div>
  );
}

export function HighlightPickerDropdown(props: ColorPickerProps<HighlightColor>) {
  return <ColorPickerDropdown {...props} options={HIGHLIGHT_OPTIONS} icon={Highlighter} label="Highlight Color" clearLabel="Remove highlight" />;
}

export function TextColorPickerDropdown(props: ColorPickerProps<TextColor>) {
  return <ColorPickerDropdown {...props} options={TEXT_COLOR_OPTIONS} defaultColor="default" icon={Baseline} label="Text Color" clearLabel="Reset text color" />;
}
