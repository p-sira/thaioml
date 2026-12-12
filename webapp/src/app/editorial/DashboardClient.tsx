'use client';

import { useState } from 'react';
import Link from 'next/link';
import { Edit2, LayoutDashboard, Search, Filter } from 'lucide-react';
import { ARTICLE_STATUSES, isArticleAssignedTo, usernames, type EditorialArticle } from '@/lib/editorial';
import { fieldStyles } from '@/components/ui/FormField';
import { classNames } from '@/lib/classNames';

interface DashboardClientProps {
  articles: EditorialArticle[];
  currentUser: string;
  isAdmin: boolean;
  isEditor: boolean;
  isAuthor: boolean;
  isReviewer: boolean;
  isStudentReviewer: boolean;
  newArticleForm?: React.ReactNode;
}

function ArticleCard({ article, currentUser }: { article: EditorialArticle; currentUser: string }) {
  const { data } = article;

  return (
    <article className="bg-background rounded-xl border border-border shadow-sm p-4 flex flex-col gap-3">
      <div>
        <div className="flex justify-between items-start mb-2">
          <h2 className="font-semibold text-foreground-strong">{data.title || 'Untitled'}</h2>
          <span className="text-xs px-2 py-1 bg-surface text-foreground-muted rounded-full font-medium whitespace-nowrap ml-2">
            Status: {data.review_status || 'unknown'}
          </span>
        </div>
        <div className="flex items-center gap-2 mb-2">
          <span className={classNames(
            'text-xs px-2 py-1 rounded font-medium',
            usernames(data.active_author).includes(currentUser.toLowerCase()) ? 'bg-green-100 text-green-700' : 'bg-surface text-foreground-muted',
          )}>
            Author: @{data.active_author || 'none'}
          </span>
        </div>
        <p className="text-xs text-foreground-muted mt-1 truncate">{article.path.split('/').pop()}</p>
      </div>

      {data.abstract && (
        <p className="text-sm text-foreground-muted line-clamp-3 bg-surface p-2 rounded border border-border">
          {data.abstract}
        </p>
      )}

      <div className="text-xs text-foreground-muted flex flex-col gap-1">
        {data.assigned_editor && <div><span className="font-medium text-foreground">Assigned editor:</span> {data.assigned_editor}</div>}
        {([
          ['Assigned student reviewers', data.assigned_student_reviewers],
          ['Assigned reviewers', data.assigned_reviewers],
          ['Authors', data.authors],
          ['Editors', data.editors],
          ['Student reviews completed', data.student_reviewers],
          ['Formal reviews completed', data.reviewers],
        ] as const).map(([label, names]) => usernames(names).length > 0 && (
          <div key={label}><span className="font-medium text-foreground">{label}:</span> {usernames(names).join(', ')}</div>
        ))}
      </div>

      <div className="mt-auto pt-3 border-t border-border">
        <Link
          href={`/editorial/${article.path}`}
          className="flex items-center justify-center gap-2 text-sm font-medium text-accent hover:opacity-80 bg-surface py-2 rounded-md transition w-full"
        >
          <Edit2 className="w-4 h-4" />
          View / Edit
        </Link>
      </div>
    </article>
  );
}

export default function DashboardClient({ articles, currentUser, isAdmin, isEditor, isAuthor, isReviewer, isStudentReviewer, newArticleForm }: DashboardClientProps) {
  const [searchQuery, setSearchQuery] = useState('');
  const [statusFilter, setStatusFilter] = useState('all');
  const [activeTab, setActiveTab] = useState<'active' | 'archived'>('active');
  const [page, setPage] = useState(1);
  const roles = { isEditor, isAuthor, isReviewer, isStudentReviewer };
  const isAssigned = (article: EditorialArticle) => isArticleAssignedTo(article, currentUser, roles);
  const [revisionSlug, setRevisionSlug] = useState('');
  const validRevisionSlug = /^[a-z0-9]+(?:-[a-z0-9]+)*(?:\.md)?$/.test(revisionSlug.trim());

  // 1. Filter by permissions / related to you
  const visibleArticles = articles.filter(article => {
    if (isAdmin) return true;
    const isRelated = isAssigned(article);

    if (isEditor) return true;

    return isRelated;
  });

  // 2. Filter by search and status
  const filteredArticles = visibleArticles.filter(article => {
    const matchesSearch = (article.data.title || '').toLowerCase().includes(searchQuery.toLowerCase());
    const matchesStatus = statusFilter === 'all' || article.data.review_status === statusFilter;
    return matchesSearch && matchesStatus;
  });

  // 3. Group into My Active vs Archived/Others
  const myActiveArticles = filteredArticles.filter(isAssigned);
  const archivedArticles = filteredArticles.filter(article => !isAssigned(article));
  const displayedArticles = activeTab === 'active' ? myActiveArticles : archivedArticles;
  const pageSize = 24;
  const pageCount = Math.max(1, Math.ceil(displayedArticles.length / pageSize));
  const currentPage = Math.min(page, pageCount);
  const pageArticles = displayedArticles.slice((currentPage - 1) * pageSize, currentPage * pageSize);

  return (
    <>
      <header className="bg-background border-b border-border px-6 py-4 flex flex-col md:flex-row md:items-center justify-between gap-4 sticky top-0 z-10 shadow-sm">
        <div className="flex items-center gap-6">
          <div>
            <h1 className="text-xl font-bold text-foreground-strong flex items-center gap-2">
              <LayoutDashboard className="w-5 h-5 text-foreground" />
              ThaiOML Studio
            </h1>
            <p className="text-sm text-foreground-muted">Editorial Dashboard</p>
          </div>
        </div>
        
        <div className="flex flex-col sm:flex-row items-center gap-3 flex-1 md:justify-center md:max-w-2xl w-full">
          <div className="relative w-full sm:w-64">
            <Search className="w-4 h-4 absolute left-3 top-1/2 -translate-y-1/2 text-foreground-muted" />
            <input 
              type="text" 
              placeholder="Search articles..." 
              value={searchQuery}
              onChange={(e) => { setSearchQuery(e.target.value); setPage(1); }}
              className={`${fieldStyles} pl-9`}
            />
          </div>
          <div className="relative w-full sm:w-48 flex items-center gap-2">
            <Filter className="w-4 h-4 text-foreground-muted" />
            <select 
              value={statusFilter}
              onChange={(e) => { setStatusFilter(e.target.value); setPage(1); }}
              className={fieldStyles}
            >
              <option value="all">All Statuses</option>
              {ARTICLE_STATUSES.map(([value, label]) => <option key={value} value={value}>{label}</option>)}
            </select>
          </div>
        </div>

        <div className="flex-shrink-0">
          {newArticleForm}
        </div>
      </header>

      <main className="flex-1 p-8 w-full max-w-7xl mx-auto flex flex-col gap-6">

      {isEditor && <div className="flex flex-wrap items-end gap-2">
        <div>
          <label htmlFor="revision-slug" className="block text-xs font-medium mb-1">Revise a published article</label>
          <input id="revision-slug" className={fieldStyles} value={revisionSlug} onChange={event => setRevisionSlug(event.target.value)} placeholder="Article filename or slug" />
        </div>
        {validRevisionSlug && <Link className="text-sm text-accent py-2" href={`/editorial/webapp/content/docs/editorial/${revisionSlug.trim().replace(/\.md$/, '')}.md?revise=1`}>Open revision</Link>}
      </div>}

      <div className="border-b border-border">
        <nav className="-mb-px flex space-x-8">
          <button
            onClick={() => { setActiveTab('active'); setPage(1); }}
            className={`
              whitespace-nowrap py-4 px-1 border-b-2 font-medium text-sm
              ${activeTab === 'active' 
                ? 'border-accent text-accent' 
                : 'border-transparent text-foreground-muted hover:text-foreground hover:border-border'}
            `}
          >
            My Active Articles
            <span className={`ml-3 py-0.5 px-2.5 rounded-full text-xs font-medium ${activeTab === 'active' ? 'bg-surface text-accent' : 'bg-surface text-foreground-strong'}`}>
              {myActiveArticles.length}
            </span>
          </button>
          <button
            onClick={() => { setActiveTab('archived'); setPage(1); }}
            className={`
              whitespace-nowrap py-4 px-1 border-b-2 font-medium text-sm
              ${activeTab === 'archived' 
                ? 'border-accent text-accent' 
                : 'border-transparent text-foreground-muted hover:text-foreground hover:border-border'}
            `}
          >
            Archived &amp; Others
            <span className={`ml-3 py-0.5 px-2.5 rounded-full text-xs font-medium ${activeTab === 'archived' ? 'bg-surface text-accent' : 'bg-surface text-foreground-strong'}`}>
              {archivedArticles.length}
            </span>
          </button>
        </nav>
      </div>

      <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6">
        {displayedArticles.length === 0 && <p className="text-sm text-foreground-muted italic col-span-full">No articles found.</p>}
        {pageArticles.map(article => <ArticleCard key={article.path} article={article} currentUser={currentUser} />)}
      </div>
      {displayedArticles.length > pageSize && (
        <nav aria-label="Article pages" className="flex items-center justify-between gap-4 text-sm">
          <button type="button" className="rounded-md border border-border px-3 py-2 disabled:opacity-50" disabled={currentPage === 1} onClick={() => setPage(currentPage - 1)}>Previous</button>
          <span className="text-foreground-muted" aria-live="polite">Page {currentPage} of {pageCount} · {displayedArticles.length} articles</span>
          <button type="button" className="rounded-md border border-border px-3 py-2 disabled:opacity-50" disabled={currentPage === pageCount} onClick={() => setPage(currentPage + 1)}>Next</button>
        </nav>
      )}
      </main>
    </>
  );
}
