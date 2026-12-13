import { parseArticleDocument, stringifyArticleDocument } from '@/lib/article-document';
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
  if (!drafts.length) return null;
  return (
    <section aria-label="Browser draft recovery" className="shrink-0 max-h-64 overflow-y-auto border-b border-border bg-surface px-3 py-2 text-sm">
      <h2 className="font-semibold">Unsaved drafts in this browser</h2>
      {drafts.map(draft => (
        <div key={draft.key} className="mt-2">
          <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
            <time dateTime={new Date(draft.updatedAt).toISOString()} className="text-foreground-muted">
              {new Date(draft.updatedAt).toLocaleString()}
            </time>
            {draft.baseSha === savedSha ? (
              <button type="button" className="font-semibold underline disabled:opacity-50" disabled={busy || dirty} onClick={() => onRestore(draft)}>
                Restore browser draft
              </button>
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
    </section>
  );
}
