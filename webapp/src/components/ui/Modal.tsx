'use client';

import * as Dialog from '@radix-ui/react-dialog';
import { useRef, type ReactNode } from 'react';
import { X } from 'lucide-react';
import { Button } from './Button';

interface ModalProps {
  title: ReactNode;
  description?: string;
  children: ReactNode;
  onClose: () => void;
  restoreFocus?: () => void;
  dismissible?: boolean;
  closeOnOutside?: boolean;
  alert?: boolean;
  showClose?: boolean;
  wide?: boolean;
}

export function Modal({ title, description, children, onClose, restoreFocus, dismissible = true, closeOnOutside = true, alert = false, showClose = true, wide = false }: ModalProps) {
  const previousFocus = useRef<HTMLElement | null>(null);
  return (
    <Dialog.Root open onOpenChange={open => { if (!open && dismissible) onClose(); }}>
      <Dialog.Portal>
        <Dialog.Overlay className="fixed inset-0 z-50 bg-black/45 backdrop-blur-2xs" onClick={event => event.stopPropagation()} />
        <Dialog.Content
          role={alert ? 'alertdialog' : 'dialog'}
          aria-modal="true"
          {...(!description ? { 'aria-describedby': undefined } : {})}
          className={`fixed left-1/2 top-1/2 z-50 max-h-[calc(100dvh-2rem)] w-[calc(100%-2rem)] ${wide ? 'max-w-6xl' : 'max-w-md'} -translate-x-1/2 -translate-y-1/2 overflow-y-auto rounded-xl border border-border bg-surface text-sm text-foreground shadow-2xl`}
          onEscapeKeyDown={event => { if (!dismissible) event.preventDefault(); }}
          onInteractOutside={event => { if (!dismissible || !closeOnOutside) event.preventDefault(); }}
          onOpenAutoFocus={event => {
            previousFocus.current = document.activeElement instanceof HTMLElement ? document.activeElement : null;
            const initial = event.target instanceof HTMLElement ? event.target.querySelector<HTMLElement>('[data-dialog-focus]') : null;
            if (initial) { event.preventDefault(); initial.focus(); }
          }}
          onCloseAutoFocus={event => {
            event.preventDefault();
            if (document.activeElement !== document.body) return;
            if (restoreFocus) restoreFocus();
            else if (previousFocus.current?.isConnected) previousFocus.current.focus();
          }}
          onClick={event => event.stopPropagation()}
          onKeyDown={event => { if (event.key !== 'Escape') event.stopPropagation(); }}
        >
          <div className="flex items-start justify-between gap-3 border-b border-border px-5 py-3.5">
            <div className="min-w-0">
              <Dialog.Title className="flex items-center gap-2 font-semibold text-foreground-strong">{title}</Dialog.Title>
              {description && <Dialog.Description className="mt-1 text-sm text-foreground-muted">{description}</Dialog.Description>}
            </div>
            {showClose && <Dialog.Close asChild><button type="button" disabled={!dismissible} aria-label="Close dialog" className="rounded-md p-1.5 text-foreground-muted hover:bg-border/60 hover:text-foreground disabled:opacity-50"><X className="h-4 w-4" /></button></Dialog.Close>}
          </div>
          {children}
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}

export function MessageDialog({ title, message, onClose, onConfirm, confirmLabel = 'Delete' }: {
  title: string;
  message: string;
  onClose: () => void;
  onConfirm?: () => void;
  confirmLabel?: string;
}) {
  return (
    <Modal title={title} description={message} onClose={onClose} alert closeOnOutside={false} showClose={false}>
      <div className="flex justify-end gap-2 p-5">
        {onConfirm ? <>
          <Button variant="ghost" data-dialog-focus onClick={onClose}>Cancel</Button>
          <Button onClick={onConfirm}>{confirmLabel}</Button>
        </> : <Button data-dialog-focus onClick={onClose}>OK</Button>}
      </div>
    </Modal>
  );
}
