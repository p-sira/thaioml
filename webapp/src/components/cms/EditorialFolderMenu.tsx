'use client';

import { ChevronDown, ChevronRight } from 'lucide-react';
import { useEffect, useId, useRef, useState, type CSSProperties } from 'react';
import { createPortal } from 'react-dom';
import { fieldStyles } from '@/components/ui/FormField';
import { editorialDivisions } from '@/lib/editorial-taxonomy';

function menuPosition(trigger: HTMLElement): CSSProperties {
  const rect = trigger.getBoundingClientRect();
  const margin = 8;
  const viewport = window.visualViewport;
  const viewportWidth = viewport?.width ?? (document.documentElement.clientWidth || window.innerWidth);
  const viewportHeight = viewport?.height ?? (document.documentElement.clientHeight || window.innerHeight);
  const viewportLeft = viewport?.offsetLeft ?? 0;
  const viewportTop = viewport?.offsetTop ?? 0;
  const viewportRight = viewportLeft + viewportWidth;
  const viewportBottom = viewportTop + viewportHeight;
  const width = Math.min(512, viewportWidth - margin * 2);
  const height = Math.min(288, viewportHeight - margin * 2);
  if (rect.right + width + margin * 2 <= viewportRight) {
    return {
      width, maxHeight: height, left: Math.max(viewportLeft + margin, rect.right + margin),
      top: Math.max(viewportTop + margin, Math.min(rect.top, viewportBottom - height - margin)),
    };
  }

  const below = viewportBottom - rect.bottom - margin * 2;
  const above = rect.top - viewportTop - margin * 2;
  const openAbove = below < height && above > below;
  return {
    width,
    left: Math.min(Math.max(viewportLeft + margin, rect.right - width), viewportRight - width - margin),
    maxHeight: Math.min(height, openAbove ? above : below),
    top: openAbove ? Math.min(rect.top, viewportBottom) - margin : Math.max(rect.bottom, viewportTop) + margin,
    ...(openAbove && { transform: 'translateY(-100%)' }),
  };
}

const paneStyles = 'pointer-events-auto min-w-0 overflow-y-auto overscroll-contain rounded-md border border-border bg-background p-1 text-sm shadow-lg';
const itemStyles = 'flex w-full items-center justify-between gap-2 rounded px-2 py-2 text-left wrap-anywhere text-foreground hover:bg-surface focus-visible:bg-surface';

export default function EditorialFolderMenu({ disabled, onSelect }: {
  disabled: boolean;
  onSelect: (division: string, section?: string) => void;
}) {
  const id = useId();
  const trigger = useRef<HTMLInputElement>(null);
  const popup = useRef<HTMLDivElement>(null);
  const sectionPane = useRef<HTMLDivElement>(null);
  const [position, setPosition] = useState<CSSProperties | null>(null);
  const [division, setDivision] = useState('');
  const [query, setQuery] = useState('');
  const open = position !== null && !disabled;
  const terms = query.toLowerCase().split(/[\s/]+/).filter(Boolean);
  const matches = (label: string) => terms.every(term => label.toLowerCase().includes(term));
  const divisions = [...editorialDivisions].flatMap(([label, sections]) => {
    const matchesDivision = matches(label);
    const matchingSections = matchesDivision ? sections : sections.filter(section => matches(`${label} / ${section}`));
    return matchesDivision || matchingSections.length ? [{ label, sections: matchingSections, matchesDivision }] : [];
  });
  const activeDivision = divisions.find(item => item.label === division)
    ?? (terms.length && divisions.length === 1 ? divisions[0] : undefined);

  useEffect(() => {
    if (!open) return;

    function dismissOutside(event: Event) {
      if (event.target instanceof Node && !popup.current?.contains(event.target) && !trigger.current?.contains(event.target)) {
        setPosition(null);
      }
    }
    function reposition() {
      if (trigger.current) setPosition(menuPosition(trigger.current));
    }
    function handleScroll(event: Event) {
      if (event.target instanceof Element && event.target.contains(trigger.current)) setPosition(null);
      if (event.target === document) reposition();
    }

    document.addEventListener('pointerdown', dismissOutside);
    document.addEventListener('focusin', dismissOutside);
    window.addEventListener('scroll', handleScroll, true);
    window.visualViewport?.addEventListener('resize', reposition);
    window.visualViewport?.addEventListener('scroll', reposition);
    window.addEventListener('resize', reposition);
    return () => {
      document.removeEventListener('pointerdown', dismissOutside);
      document.removeEventListener('focusin', dismissOutside);
      window.removeEventListener('scroll', handleScroll, true);
      window.visualViewport?.removeEventListener('resize', reposition);
      window.visualViewport?.removeEventListener('scroll', reposition);
      window.removeEventListener('resize', reposition);
    };
  }, [open]);

  useEffect(() => {
    if (open && division) sectionPane.current?.querySelector('button')?.focus({ preventScroll: true });
  }, [open, division]);

  function show() {
    if (open || !trigger.current) return;
    setDivision('');
    setQuery('');
    setPosition(menuPosition(trigger.current));
  }

  function openDivision(label: string) {
    if (division === label) sectionPane.current?.querySelector('button')?.focus();
    else setDivision(label);
  }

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
      <div className="relative">
        <input ref={trigger} type="text" role="combobox" disabled={disabled}
          className={`${fieldStyles} pr-9 ${open ? 'border-accent' : ''}`}
          aria-label="Specialties" aria-haspopup="dialog" aria-expanded={open} aria-controls={open ? id : undefined}
          placeholder="Search specialties" value={open ? query : ''} autoComplete="off"
          onFocus={show} onClick={show}
          onChange={event => {
            show();
            setQuery(event.target.value);
          }}
          onKeyDown={event => {
            if (event.nativeEvent.isComposing) return;
            if (event.key === 'ArrowDown') {
              event.preventDefault();
              if (open) (sectionPane.current ?? popup.current)?.querySelector('button')?.focus();
              else show();
            }
            if (event.key === 'Escape' && open) {
              event.preventDefault();
              event.stopPropagation();
              close();
            }
          }} />
        <ChevronDown aria-hidden="true" className="pointer-events-none absolute right-3 top-1/2 size-4 -translate-y-1/2 text-foreground-muted" />
      </div>
      {open && createPortal(
        <div ref={popup} id={id} role="dialog" aria-label="Choose a specialty"
          className="pointer-events-none fixed z-[70] grid grid-cols-2 items-start gap-1.5"
          style={position}
          onKeyDown={event => {
            if (event.key === 'Escape') {
              event.preventDefault();
              event.stopPropagation();
              close();
            }
            if ((event.key === 'ArrowDown' || event.key === 'ArrowUp') && event.target instanceof HTMLButtonElement) {
              const options = [...(event.target.closest('[role="group"]')?.querySelectorAll('button') ?? [])];
              const next = options.indexOf(event.target) + (event.key === 'ArrowDown' ? 1 : -1);
              event.preventDefault();
              if (next < 0) trigger.current?.focus({ preventScroll: true });
              else options[next]?.focus();
            }
          }}>
          <div role="group" aria-label="Editorial divisions" className={paneStyles} style={{ maxHeight: position.maxHeight }}>
            {!divisions.length && <p role="status" className="px-2 py-2 text-foreground-muted">No matching specialties</p>}
            {divisions.map(({ label, sections }) => {
              const expanded = Boolean(sections.length && activeDivision?.label === label);
              return (
                <button key={label} type="button" className={`${itemStyles} ${expanded ? 'bg-surface font-semibold' : ''}`}
                  aria-expanded={sections.length ? expanded : undefined}
                  aria-controls={expanded ? `${id}-sections` : undefined}
                  onClick={() => sections.length ? openDivision(label) : select(label)}
                  onKeyDown={event => {
                    if (event.key === 'ArrowRight' && sections.length) {
                      event.preventDefault();
                      openDivision(label);
                    }
                  }}>
                  {label}
                  {sections.length > 0 && <ChevronRight aria-hidden="true" className="size-4 shrink-0 text-foreground-muted" />}
                </button>
              );
            })}
          </div>
          {activeDivision && activeDivision.sections.length > 0 && (
            <div key={activeDivision.label} ref={sectionPane} id={`${id}-sections`} role="group"
              aria-label={`${activeDivision.label} sections`}
              className={paneStyles} style={{ maxHeight: position.maxHeight }}
              onKeyDown={event => {
                if (event.key === 'ArrowLeft') {
                  event.preventDefault();
                  popup.current?.querySelector<HTMLButtonElement>('button[aria-expanded="true"]')?.focus();
                }
              }}>
              {activeDivision.matchesDivision && <>
                <button type="button" className={`${itemStyles} font-medium`} onClick={() => select(activeDivision.label)}>
                  {activeDivision.label}
                </button>
                <hr className="my-1 border-border" />
              </>}
              {activeDivision.sections.map(section => (
                <button key={section} type="button" className={itemStyles} onClick={() => select(activeDivision.label, section)}>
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
