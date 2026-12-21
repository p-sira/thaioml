'use client';

import { useState, useLayoutEffect, type FormEvent, type RefObject } from 'react';
import { Tabs, TabsContent, TabsList, TabsTrigger } from 'fumadocs-ui/components/tabs.unstyled';
import { Modal } from '@/components/ui/Modal';
import { Button } from '@/components/ui/Button';
import { snomedLinkId } from '@/lib/terminology';
import { TermSearchForm, type TermMappingFields, type TermSearchSnapshot } from './TermSearchDialog';

export interface LinkDialogSnapshot {
  tab: string;
  url: string;
  allOccurrences: boolean;
}

interface LinkDialogProps {
  resumeFailed?: boolean;
  initialSearch?: TermSearchSnapshot;
  searchSnapshotRef?: RefObject<TermSearchSnapshot | null>;
  initialDialog?: LinkDialogSnapshot;
  dialogSnapshotRef?: RefObject<LinkDialogSnapshot | null>;
  candidateDropdown?: boolean;
  inline?: {
    initialUrl: string;
    selectedText?: string;
    onSave?: (url: string) => boolean | void;
    onInsertConcept: (id: string, term: string) => void;
    onRemove?: () => void;
  };
  mapping?: TermMappingFields & {
    current?: { id: string; term: string };
    onSave: (id: string, term: string) => void;
  };
  onClose: () => void;
}

const tabClass = 'rounded-md px-3 py-1.5 text-sm font-medium text-foreground-muted hover:text-foreground data-[state=active]:bg-surface data-[state=active]:text-foreground';

export default function LinkDialog({ inline, mapping, onClose, candidateDropdown, initialSearch, resumeFailed, searchSnapshotRef, initialDialog, dialogSnapshotRef }: LinkDialogProps) {
  const initialUrl = inline?.initialUrl ?? '';
  const isSnomedLink = /^snomed:/i.test(initialUrl);
  const currentId = snomedLinkId(initialUrl);
  const [tab, setTab] = useState(initialDialog?.tab ?? (inline?.onSave && initialUrl && !isSnomedLink ? 'external' : 'snomed'));
  const [url, setUrl] = useState(initialDialog?.url ?? (isSnomedLink ? '' : initialUrl));
  const [urlError, setUrlError] = useState('');
  const [allOccurrences, setAllOccurrences] = useState(initialDialog?.allOccurrences ?? Boolean(mapping));
  const activeMapping = allOccurrences ? mapping : undefined;
  const current = mapping?.current ?? (currentId ? { id: currentId, term: '' } : undefined);
  const isEditing = Boolean(initialUrl || mapping?.current);
  const onRemove = initialUrl ? inline?.onRemove : undefined;
  const title = isEditing ? 'Edit Link' : 'Insert Link';

  useLayoutEffect(() => {
    if (!dialogSnapshotRef) return;
    dialogSnapshotRef.current = { tab, url, allOccurrences };
    return () => { dialogSnapshotRef.current = null; };
  }, [dialogSnapshotRef, tab, url, allOccurrences]);

  function saveExternalLink(event: FormEvent) {
    event.preventDefault();
    const trimmed = url.trim();
    if (!inline?.onSave || !trimmed) return;

    const destination = /^[a-z][a-z\d+.-]*:/i.test(trimmed) || /^[/#]/.test(trimmed)
      ? trimmed
      : `https://${trimmed}`;
    if (/^snomed:/i.test(destination)) {
      setUrlError('Use the SNOMED CT tab to find a concept.');
    } else if (inline.onSave(destination) === false) {
      setUrlError('Enter a valid link destination.');
    }
  }

  const search = (
    <div className="space-y-4">
      {inline && mapping && (
        <label className="flex items-center gap-2">
          <input type="checkbox" checked={allOccurrences} onChange={event => setAllOccurrences(event.target.checked)} />
          Link all occurrences
        </label>
      )}
      <TermSearchForm
        initialSearch={initialSearch}
        resumeFailed={resumeFailed}
        searchSnapshotRef={searchSnapshotRef}
        initialQuery={mapping?.phrase ?? inline?.selectedText?.trim() ?? ''}
        current={current}
        mapping={activeMapping}
        autoFocus={tab === 'snomed'}
        candidateDropdown={candidateDropdown}
        onInsert={(id, term) => {
          if (activeMapping) activeMapping.onSave(id, term);
          else inline?.onInsertConcept(id, term);
        }}
        onClose={onClose}
        onRemove={onRemove}
        submitLabel={isEditing || activeMapping ? 'Save link' : 'Insert link'}
      />
    </div>
  );

  return (
    <Modal title={title} onClose={onClose}>
      {inline?.onSave ? (
        <Tabs value={tab} onValueChange={setTab} className="space-y-4 p-5">
          <TabsList aria-label="Link type" className="grid grid-cols-2 gap-1 rounded-lg border border-border bg-background p-1">
            <TabsTrigger value="snomed" className={tabClass}>SNOMED CT</TabsTrigger>
            <TabsTrigger value="external" className={tabClass}>External link</TabsTrigger>
          </TabsList>
          <TabsContent value="snomed" forceMount hidden={tab !== 'snomed'}>
            {search}
          </TabsContent>
          <TabsContent value="external" forceMount hidden={tab !== 'external'}>
            <form onSubmit={saveExternalLink} className="space-y-4">
              {inline.selectedText && <p className="break-words text-xs text-foreground-muted">Selected text: {inline.selectedText}</p>}
              <div className="space-y-2">
                <label htmlFor="link-url-input" className="block text-xs font-medium">Destination URL</label>
                <input
                  id="link-url-input"
                  data-dialog-focus={tab === 'external' ? true : undefined}
                  onFocus={event => event.target.select()}
                  value={url}
                  onChange={event => {
                    setUrl(event.target.value);
                    setUrlError('');
                  }}
                  placeholder="https://example.com"
                  className="w-full rounded border border-border bg-background p-2 font-mono"
                  required
                />
                {urlError && <p role="alert" className="text-red-600 dark:text-red-400">{urlError}</p>}
              </div>
              <div className="flex flex-wrap items-center justify-end gap-2">
                {onRemove && <Button variant="ghost" onClick={onRemove} className="mr-auto text-red-600 hover:bg-red-500/10 dark:text-red-400">Remove link</Button>}
                <Button variant="ghost" onClick={onClose}>Cancel</Button>
                <Button type="submit" disabled={!url.trim()}>
                  {isEditing ? 'Save changes' : 'Insert link'}
                </Button>
              </div>
            </form>
          </TabsContent>
        </Tabs>
      ) : (
        <div className="p-5">{search}</div>
      )}
    </Modal>
  );
}
