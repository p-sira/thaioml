'use client';

import { useState } from 'react';
import { useRouter } from 'next/navigation';
import { getSnomedSuggestion, type SnomedCandidate } from '@/app/actions/medical';
import SnomedCandidateList from '@/components/cms/SnomedCandidateList';
import { Loader2, Plus } from 'lucide-react';
import { Button } from '@/components/ui/Button';
import { Modal, MessageDialog } from '@/components/ui/Modal';
import { FormField, fieldStyles } from '@/components/ui/FormField';
import { studioArticleHref } from '@/lib/studio-article-route';

export default function NewArticleForm() {
  const router = useRouter();
  const [isOpen, setIsOpen] = useState(false);
  const [message, setMessage] = useState('');
  const [title, setTitle] = useState('');
  const [isCreating, setIsCreating] = useState(false);
  const [candidates, setCandidates] = useState<SnomedCandidate[]>([]);

  const createArticle = (candidate: SnomedCandidate) => {
    const kebabTitle = candidate.term.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/(^-|-$)+/g, '');
    const slug = `${kebabTitle || 'article'}-${candidate.id}.md`;
    const articleTitle = candidates.length > 1 ? candidate.term : title.trim();
    router.push(`${studioArticleHref(`editorial/${slug}`)}?title=${encodeURIComponent(articleTitle)}&snomed_id=${candidate.id}`);
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!title.trim()) return;
    
    setIsCreating(true);
    setCandidates([]);
    try {
      const data = await getSnomedSuggestion(title);
      if ('error' in data) {
        setMessage(data.error);
      } else if (data.candidates.length === 1) {
        createArticle(data.candidates[0]);
      } else if (data.candidates.length > 1) {
        setCandidates(data.candidates);
      } else {
        setMessage('Failed to find a confident SNOMED CT concept for this title. Article creation is blocked to maintain strictness.');
      }
    } catch (error) {
      console.error(error);
      setMessage('Error resolving SNOMED ID. Make sure the RAG backend is running.');
    } finally {
      setIsCreating(false);
    }
  };

  const close = () => { setIsOpen(false); setCandidates([]); };
  return (
    <>
      <Button
        onClick={() => setIsOpen(true)}
        className="shadow-sm"
      >
        <Plus className="w-4 h-4" />
        New Article
      </Button>
      {isOpen && <Modal title="Create New Article" description="Enter a descriptive title and choose the intended SNOMED CT concept if several meanings match."
        onClose={close} dismissible={!isCreating} closeOnOutside={false}>
        
        <form onSubmit={handleSubmit} className="p-6">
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
          {candidates.length > 1 && <div className="mb-6 space-y-2 text-sm">
            <p>Select the intended SNOMED CT concept to create the article.</p>
            <SnomedCandidateList candidates={candidates} onSelect={createArticle} />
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
              disabled={isCreating || !title.trim() || candidates.length > 1}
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
