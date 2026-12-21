'use client';

import { needsReload, requestStudioReload } from '@/lib/studio-version';
import { useEffect, useImperativeHandle, useState, type Ref } from 'react';
import { getSnomedSuggestion, type SnomedCandidate } from '@/app/actions/medical';
import SnomedCandidateList from '@/components/cms/SnomedCandidateList';
import { Loader2, Plus } from 'lucide-react';
import { Button } from '@/components/ui/Button';
import { Modal, MessageDialog } from '@/components/ui/Modal';
import { FormField, fieldStyles } from '@/components/ui/FormField';
import { studioNewArticleHref } from '@/lib/studio-article-route';

export default function NewArticleForm({ viewer, ref }: { viewer?: string; ref?: Ref<() => boolean> }) {
  const key = `thaioml.studio.newArticle.${viewer}`;
  const [updated, setUpdated] = useState(false);
  const [isOpen, setIsOpen] = useState(false);
  const [message, setMessage] = useState('');
  const [title, setTitle] = useState('');
  const [isCreating, setIsCreating] = useState(false);
  const [candidates, setCandidates] = useState<SnomedCandidate[]>([]);

  useImperativeHandle(ref, () => () => {
    if (isCreating || candidates.length || message) return false;
    if (!title) return true;
    try {
      sessionStorage.setItem(key, title);
      return sessionStorage.getItem(key) === title;
    } catch {
      return false;
    }
  }, [key, title, isCreating, candidates.length, message]);

  useEffect(() => {
    if (!viewer) return;
    try {
      const saved = sessionStorage.getItem(key);
      if (!saved) return;
      sessionStorage.removeItem(key);
      queueMicrotask(() => {
        setTitle(saved);
        setIsOpen(true);
      });
    } catch { /* Storage may be unavailable. */ }
  }, [viewer, key]);

  const createArticle = (candidate: SnomedCandidate, tab: Window | null) => {
    if (!tab || tab.closed) {
      setMessage('The browser blocked or closed the article tab. Select the concept to try opening it again.');
      return false;
    }
    tab.opener = null;
    const articleTitle = candidates.length > 1 ? candidate.term : title.trim();
    tab.location.replace(studioNewArticleHref({ id: candidate.id, label: candidate.term }, articleTitle));
    setIsOpen(false);
    setCandidates([]);
    setTitle('');
    return true;
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!title.trim()) return;
    
    setIsCreating(true);
    setCandidates([]);
    // Reserve the tab during the submit gesture; the SNOMED lookup is asynchronous.
    const tab = window.open('', '_blank');
    if (tab) tab.opener = null;
    let opened = false;
    try {
      const data = await getSnomedSuggestion(title);
      if ('error' in data) {
        setMessage(data.error);
      } else if (data.candidates.length === 1) {
        opened = createArticle(data.candidates[0], tab);
        if (!opened) setCandidates(data.candidates);
      } else if (data.candidates.length > 1) {
        setCandidates(data.candidates);
      } else {
        setMessage('Failed to find a confident SNOMED CT concept for this title. Article creation is blocked to maintain strictness.');
      }
    } catch (error) {
      if (needsReload(error)) {
        setUpdated(true);
        return requestStudioReload();
      }
      console.error(error);
      setMessage('Error resolving SNOMED ID. Make sure the RAG backend is running.');
    } finally {
      if (!opened) tab?.close();
      setIsCreating(false);
    }
  };

  const close = () => { setIsOpen(false); setCandidates([]); };
  return (
    <>
      <Button
        data-studio-pending={isCreating || candidates.length || message ? '' : undefined}
        onClick={() => setIsOpen(true)}
        className="shadow-sm"
      >
        <Plus className="w-4 h-4" />
        New Article
      </Button>
      {isOpen && <Modal title="Create New Article" description="Enter a descriptive title and choose the intended SNOMED CT concept if several meanings match."
        onClose={close} dismissible={!isCreating} closeOnOutside={false}>
        
        <form onSubmit={handleSubmit} className="p-6" data-studio-resumable>
          {updated && <p role="status" className="mb-4 text-sm">
            Studio has updated. Pause to reload and restore your title, then try again.
            If the tab stays open, copy the title and close this dialog to reload manually.
          </p>}
          <FormField label="Article Title" htmlFor="article-title" className="mb-6">
            <input
              id="article-title"
              type="text"
              data-dialog-focus
              value={title}
              disabled={isCreating}
              onChange={(e) => { setTitle(e.target.value); setCandidates([]); }}
              className={fieldStyles}
              placeholder="e.g. Myocardial Infarction"
              required
            />
          </FormField>
          {candidates.length > 0 && <div className="mb-6 space-y-2 text-sm">
            <p>Select the intended SNOMED CT concept to create the article.</p>
            <SnomedCandidateList candidates={candidates} onSelect={candidate => createArticle(candidate, window.open('', '_blank'))} />
          </div>}
          
          <div className="flex justify-end gap-3">
            <Button
              onClick={close}
              disabled={isCreating}
              variant="ghost"
            >
              Cancel
            </Button>
            <Button
              type="submit"
              disabled={isCreating || !title.trim() || candidates.length > 0}
            >
              {isCreating ? (
                <>
                  <Loader2 className="w-4 h-4 animate-spin" />
                  Resolving SNOMED...
                </>
              ) : (
                'Create & Edit'
              )}
            </Button>
          </div>
        </form>
        {message && <MessageDialog title="Unable to create article" message={message} onClose={() => setMessage('')} />}
      </Modal>}
    </>
  );
}
