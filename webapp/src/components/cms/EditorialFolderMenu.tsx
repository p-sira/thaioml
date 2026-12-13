'use client';

import { ChevronDown, ChevronRight } from 'lucide-react';
import { useEffect, useId, useRef, useState, type CSSProperties } from 'react';
import { createPortal } from 'react-dom';
import { fieldStyles } from '@/components/ui/FormField';
import { editorialDivisions } from '@/lib/editorial-taxonomy';

function menuPosition(trigger: HTMLElement): CSSProperties {
  const rect = trigger.getBoundingClientRect();
  const margin = 8;
  const viewportWidth = document.documentElement.clientWidth || window.innerWidth;
  const viewportHeight = document.documentElement.clientHeight || window.innerHeight;
  const width = Math.min(512, viewportWidth - margin * 2);
  const height = Math.min(288, viewportHeight - margin * 2);
  if (rect.right + width + margin * 2 <= viewportWidth) {
    return {
      width, maxHeight: height, left: rect.right + margin,
      top: Math.max(margin, Math.min(rect.top, viewportHeight - height - margin)),
    };
  }

  const below = viewportHeight - rect.bottom - margin * 2;
  const above = rect.top - margin * 2;
  const openAbove = below < height && above > below;
  return {
    width,
    left: Math.min(Math.max(margin, rect.right - width), viewportWidth - width - margin),
    maxHeight: Math.min(height, openAbove ? above : below),
    ...(openAbove ? { bottom: viewportHeight - rect.top + margin } : { top: rect.bottom + margin }),
  };
}

const paneStyles = 'pointer-events-auto min-w-0 overflow-y-auto overscroll-contain rounded-md border border-border bg-background p-1 text-sm shadow-lg';
const itemStyles = 'flex w-full items-center justify-between gap-2 rounded px-2 py-2 text-left wrap-anywhere text-foreground hover:bg-surface focus-visible:bg-surface';

export default function EditorialFolderMenu({ disabled, onSelect }: {
  disabled: boolean;
  onSelect: (division: string, section?: string) => void;
}) {
  const id = useId();
  const trigger = useRef<HTMLButtonElement>(null);
  const popup = useRef<HTMLDivElement>(null);
  const sectionPane = useRef<HTMLDivElement>(null);
  const [position, setPosition] = useState<CSSProperties | null>(null);
  const [division, setDivision] = useState('');
  const open = position !== null && !disabled;

  useEffect(() => {
    if (!open) return;
    popup.current?.querySelector('button')?.focus({ preventScroll: true });

    function dismissOutside(event: Event) {
      if (event.target instanceof Node && !popup.current?.contains(event.target) && !trigger.current?.contains(event.target)) {
        setPosition(null);
      }
    }
    function dismissOnScroll(event: Event) {
      if (event.target instanceof Node && !popup.current?.contains(event.target)) setPosition(null);
    }
    function reposition() {
      if (trigger.current) setPosition(menuPosition(trigger.current));
    }

    document.addEventListener('pointerdown', dismissOutside);
    document.addEventListener('focusin', dismissOutside);
    window.addEventListener('scroll', dismissOnScroll, true);
    window.addEventListener('resize', reposition);
    return () => {
      document.removeEventListener('pointerdown', dismissOutside);
      document.removeEventListener('focusin', dismissOutside);
      window.removeEventListener('scroll', dismissOnScroll, true);
      window.removeEventListener('resize', reposition);
    };
  }, [open]);

  useEffect(() => {
    if (open && division) sectionPane.current?.querySelector('button')?.focus({ preventScroll: true });
  }, [open, division]);

  function close() {
    setPosition(null);
    trigger.current?.focus({ preventScroll: true });
  }

  function select(folder: string, section?: string) {
    onSelect(folder, section && `${folder} / ${section}`);
    close();
  }

  return (
    <>
      <button ref={trigger} type="button" disabled={disabled}
        className={`${fieldStyles} flex items-center justify-between gap-2 text-left ${open ? 'border-accent' : ''}`}
        aria-haspopup="dialog" aria-expanded={open} aria-controls={open ? id : undefined}
        onClick={() => {
          if (open) close();
          else if (trigger.current) {
            setDivision('');
            setPosition(menuPosition(trigger.current));
          }
        }}>
        <span className="text-foreground-muted">Select a folder</span>
        <ChevronDown aria-hidden="true" className="size-4 shrink-0 text-foreground-muted" />
      </button>
      {open && createPortal(
        <div ref={popup} id={id} role="dialog" aria-label="Choose a virtual folder"
          className="pointer-events-none fixed z-[70] grid grid-cols-2 items-start gap-1.5"
          style={position}
          onKeyDown={event => {
            if (event.key === 'Escape') {
              event.preventDefault();
              event.stopPropagation();
              close();
            }
          }}>
          <div role="group" aria-label="Editorial divisions" className={paneStyles} style={{ maxHeight: position.maxHeight }}>
            {[...editorialDivisions].map(([label, sections]) => (
              <button key={label} type="button" className={`${itemStyles} ${division === label ? 'bg-surface font-semibold' : ''}`}
                aria-expanded={sections.length ? division === label : undefined}
                aria-controls={division === label ? `${id}-sections` : undefined}
                onClick={() => sections.length ? setDivision(label) : select(label)}
                onKeyDown={event => {
                  if (event.key === 'ArrowRight' && sections.length) {
                    event.preventDefault();
                    if (division === label) sectionPane.current?.querySelector('button')?.focus();
                    else setDivision(label);
                  }
                }}>
                {label}
                {sections.length > 0 && <ChevronRight aria-hidden="true" className="size-4 shrink-0 text-foreground-muted" />}
              </button>
            ))}
          </div>
          {division && (
            <div key={division} ref={sectionPane} id={`${id}-sections`} role="group" aria-label={`${division} sections`}
              className={paneStyles} style={{ maxHeight: position.maxHeight }}
              onKeyDown={event => {
                if (event.key === 'ArrowLeft') {
                  event.preventDefault();
                  popup.current?.querySelector<HTMLButtonElement>('button[aria-expanded="true"]')?.focus();
                }
              }}>
              <button type="button" className={`${itemStyles} font-medium`} onClick={() => select(division)}>
                {division}
              </button>
              <hr className="my-1 border-border" />
              {(editorialDivisions.get(division) ?? []).map(section => (
                <button key={section} type="button" className={itemStyles} onClick={() => select(division, section)}>
                  {section}
                </button>
              ))}
            </div>
          )}
        </div>, document.body,
      )}
    </>
  );
}
