import { useState } from 'react';
import { parseArticleDocument, stringifyArticleDocument } from '@/lib/article-document';
import { Button } from '@/components/ui/Button';
import { Modal } from '@/components/ui/Modal';
import type { BrowserDraft } from './useBrowserDrafts';

function copyableMarkdown(draft: BrowserDraft) {
  try {
    return stringifyArticleDocument(draft.body, parseArticleDocument(draft.metadata).data);
  } catch {
    return `${draft.metadata}\n${draft.body}`;
  }
}

export default function BrowserDraftRecovery({ drafts, savedSha, busy, dirty, onRestore, onDiscard }: {
  drafts: BrowserDraft[];
  savedSha: string | null;
  busy: boolean;
  dirty: boolean;
  onRestore: (draft: BrowserDraft) => void;
  onDiscard: (draft: BrowserDraft) => void;
}) {
  const [open, setOpen] = useState(true);
  if (!drafts.length) return null;
  const close = () => setOpen(false);
  return (
    <>
      <div className="shrink-0 border-b border-border bg-surface px-3 py-1">
        <Button size="sm" variant="ghost" onClick={() => setOpen(true)}>Browser drafts</Button>
      </div>
      {open && <Modal title="Recover unsaved edits" description="This browser has unsaved edits for this article." onClose={close} closeOnOutside={false}>
        <div className="space-y-3 px-5 py-4">
          {drafts.map(draft => (
            <div key={draft.key} className="rounded-md border border-border p-3">
              <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
                <time dateTime={new Date(draft.updatedAt).toISOString()} className="text-foreground-muted">
                  {new Date(draft.updatedAt).toLocaleString()}
                </time>
                {draft.baseSha === savedSha ? (
                  <Button size="sm" disabled={busy || dirty} onClick={() => { onRestore(draft); close(); }}>
                    Restore browser draft
                  </Button>
                ) : (
                  <span className="text-foreground-muted">GitHub has changed since this copy. Copy your edits into the current revision.</span>
                )}
                {dirty && draft.baseSha === savedSha && <span className="text-foreground-muted">Save your open edits before restoring.</span>}
                <button type="button" className="underline disabled:opacity-50" disabled={busy} onClick={() => onDiscard(draft)}>Delete browser copy</button>
              </div>
              <details className="mt-1">
                <summary className="w-fit cursor-pointer underline">View or copy Markdown</summary>
                <textarea
                  aria-label="Browser draft Markdown"
                  className="mt-1 w-full rounded border border-border bg-background p-2 font-mono text-xs"
                  rows={5}
                  readOnly
                  value={copyableMarkdown(draft)}
                  onFocus={event => event.currentTarget.select()}
                />
              </details>
            </div>
          ))}
        </div>
        <div className="flex justify-end border-t border-border px-5 py-3">
          <Button variant="secondary" data-dialog-focus onClick={close}>Keep editing</Button>
        </div>
      </Modal>}
    </>
  );
}
