'use client';

import { useCallback, useEffect, useMemo, useRef } from 'react';
import Link from 'next/link';
import { Edit2, LayoutDashboard, Search, Filter, Folder, FolderOpen, Users } from 'lucide-react';
import { MAX_EDITORIAL_QUERY_LENGTH, normalizeEditorialSearch } from '@/lib/editorial-search';
import { articleSynonyms } from '@/lib/article-synonyms';
import { ARTICLE_STATUSES, EDITORIAL_DISPLAY_SIZE, editorialConcept, isArticleAssignedTo, contributorIds, type EditorialArticle } from '@/lib/editorial';
import { fieldStyles } from '@/components/ui/FormField';
import { buttonStyles } from '@/components/ui/Button';
import { classNames } from '@/lib/classNames';
import { ALL_ARTICLES, buildEditorialFolders, editorialFolderValues, findEditorialFolder, type EditorialFolder } from '@/lib/editorial-folders';
import { canEditEditorialMetadata, canManageLibraryRedirects, isScopedEditor, isUnrestrictedEditor, type EditorialActor } from '@/lib/editorial-access';
import { canUseCertificates } from '@/lib/certificate-policy';
import { canManageEditorialUsers } from '@/lib/editorial-roles';
import { useRecentArticlePaths } from './studio-history';
import { useDashboardView, useDashboardScroll } from './dashboard-view';
import { studioArticleHref, studioRevisionHref } from '@/lib/studio-article-route';
import MissingArticles, { useMissingArticles } from './MissingArticles';

export interface DashboardClientProps {
  articles: EditorialArticle[];
  publishedArticles?: EditorialArticle[];
  publishedLoading?: boolean;
  publishedError?: boolean;
  historyUserId?: string;
  currentUser: string;
  actor?: EditorialActor;
  isAdmin: boolean;
  isEditor: boolean;
  isAuthor: boolean;
  isReviewer: boolean;
  isStudentReviewer: boolean;
  browseOnly?: boolean;
  newArticleForm?: React.ReactNode;
  onSearch?: (filters: { query: string; status?: string }) => void;
  foldersComplete?: boolean;
  pagination?: { hasMore: boolean; loading: boolean; error: boolean; paused?: boolean; loadMore: () => void };
}

const isPublished = (article: EditorialArticle) => article.path.startsWith('articles/');
const revisionPath = (article: EditorialArticle) => article.path.replace('articles/', 'editorial/');
const articleHref = (article: EditorialArticle) => isPublished(article) ? studioRevisionHref(article.path) : studioArticleHref(article.path);

// Keep the dashboard available while editing articles in separate tabs.
function ArticleCard({ article, currentUser }: { article: EditorialArticle; currentUser: string }) {
  const { data } = article;
  const published = isPublished(article);
  const contributor = (id: string) => data.contributor_names?.[id] || 'Contributor';

  return (
    <article className="bg-background rounded-xl border border-border shadow-sm p-4 flex min-w-0 flex-col gap-3 wrap-anywhere">
      <div>
        <div className="flex flex-wrap justify-between items-start gap-2 mb-2">
          <h2 className="min-w-0 font-semibold text-foreground-strong">
            <a href={articleHref(article)} target="_blank" rel="noopener" className="text-accent hover:underline focus-visible:underline">
              {data.title || 'Untitled'}
            </a>
          </h2>
          <span className="article-status text-xs px-2 py-1 bg-surface text-foreground-muted rounded-full font-medium max-w-full" data-status={data.review_status}>
            Status: {ARTICLE_STATUSES.find(([value]) => value === data.review_status)?.[1] || data.review_status || 'Unknown'}
          </span>
        </div>
        {!published && <div className="flex items-center gap-2 mb-2">
          <span className={classNames(
            'text-xs px-2 py-1 rounded font-medium',
            contributorIds(data.active_author).includes(currentUser) ? 'bg-green-100 text-green-700' : 'bg-surface text-foreground-muted',
          )}>
            Author: {data.active_author ? contributor(data.active_author) : 'None'}
          </span>
        </div>}
        <p className="text-xs text-foreground-muted mt-1 truncate">{article.path.split('/').pop()}</p>
      </div>

      {data.abstract && (
        <p className="text-sm text-foreground-muted line-clamp-3 bg-surface p-2 rounded border border-border">
          {data.abstract}
        </p>
      )}

      <div className="text-xs text-foreground-muted flex flex-col gap-1">
        {data.assigned_editor && <div><span className="font-medium text-foreground">Assigned editor:</span> {contributor(data.assigned_editor)}</div>}
        {([
          ['Divisions', data.editorial_division],
          ['Sections', data.editorial_section],
        ] as const).map(([label, value]) => {
          const labels = editorialFolderValues(value);
          return labels.length > 0 && <div key={label}><span className="font-medium text-foreground">{label}:</span> {labels.join(', ')}</div>;
        })}
        {([
          ['Assigned student reviewers', data.assigned_student_reviewers],
          ['Assigned reviewers', data.assigned_reviewers],
          ['Authors', data.authors],
          ['Editors', data.editors],
          ['Student reviews completed', data.student_reviewers],
          ['Formal reviews completed', data.reviewers],
        ] as const).map(([label, names]) => contributorIds(names).length > 0 && (
          <div key={label}><span className="font-medium text-foreground">{label}:</span> {contributorIds(names).map(contributor).join(', ')}</div>
        ))}
      </div>

      <div className="mt-auto pt-3 border-t border-border">
        <a
          href={articleHref(article)}
          target="_blank" rel="noopener"
          className="flex items-center justify-center gap-2 text-sm font-medium text-accent hover:opacity-80 bg-surface py-2 rounded-md transition w-full"
        >
          <Edit2 className="w-4 h-4" />
          {published ? 'Revise' : 'View / Edit'}
        </a>
      </div>
    </article>
  );
}

function FolderNavigation({ folder, selected, onSelect, showCounts, depth = 0 }: {
  folder: EditorialFolder; selected: string; onSelect: (id: string) => void; showCounts: boolean; depth?: number;
}) {
  const active = selected === folder.id;
  const open = folder.id === ALL_ARTICLES || active || selected.startsWith(folder.id + '/');
  const FolderIcon = open ? FolderOpen : Folder;
  return (
    <li>
      <button type="button" aria-current={active ? 'true' : undefined}
        className={classNames('flex w-full items-center gap-2 rounded-md py-2 pr-2 text-sm text-left hover:bg-surface',
          active ? 'bg-surface font-semibold text-accent' : 'text-foreground')}
        style={{ paddingLeft: 8 + depth * 14 }}
        onClick={() => onSelect(folder.id)}>
        <FolderIcon className="h-4 w-4 shrink-0" aria-hidden="true" />
        <span className="min-w-0 flex-1 break-words">{folder.label}</span>
        {showCounts && <span className="text-xs tabular-nums text-foreground-muted">{folder.articles.size}</span>}
      </button>
      {open && folder.children.length > 0 && <ul>
        {folder.children.map(child => <FolderNavigation key={child.id} folder={child} selected={selected} onSelect={onSelect} showCounts={showCounts} depth={depth + 1} />)}
      </ul>}
    </li>
  );
}

export default function DashboardClient({ articles, publishedArticles, publishedLoading = false, publishedError = false, historyUserId, currentUser, actor, isAdmin, isEditor, isAuthor, isReviewer, isStudentReviewer, browseOnly = false, newArticleForm, pagination, onSearch, foldersComplete }: DashboardClientProps) {
  const [{ searchQuery, statusFilter, activeTab, visibleCount, folderId }, updateView] = useDashboardView(currentUser);
  const missing = browseOnly || activeTab === 'missing';
  const missingArticles = useMissingArticles(missing, currentUser);
  useEffect(() => {
    onSearch?.(missing ? { query: '' } : { query: searchQuery, status: statusFilter === 'all' ? undefined : statusFilter });
  }, [onSearch, searchQuery, statusFilter, missing]);
  const scopedEditor = Boolean(actor && isScopedEditor(actor.roles) && !isUnrestrictedEditor(actor.roles));
  const chief = actor?.roles.includes('editor_in_chief') ?? false;
  const canManageUsers = actor ? canManageEditorialUsers(actor.roles) : isEditor;
  const visibleArticles = useMemo(() => {
    const drafts = articles.filter(article =>
      isAdmin || isEditor || isArticleAssignedTo(article, currentUser, { isEditor, isAuthor, isReviewer, isStudentReviewer })
    );
    if (!isEditor || !publishedArticles) return drafts;
    const draftPaths = new Set(drafts.map(article => article.path));
    return [...drafts, ...publishedArticles.filter(article => !draftPaths.has(revisionPath(article)) &&
      (!scopedEditor || actor && canEditEditorialMetadata(article.data, actor)))];
  }, [articles, publishedArticles, currentUser, actor, scopedEditor, isAdmin, isEditor, isAuthor, isReviewer, isStudentReviewer]);
  const recentArticles = useRecentArticlePaths(historyUserId).flatMap(path => {
    const article = visibleArticles.find(candidate => revisionPath(candidate) === path);
    return article ? [article] : [];
  });
  const folders = useMemo(() => buildEditorialFolders(visibleArticles), [visibleArticles]);
  const selectedFolder = useMemo(() => findEditorialFolder(folders, folderId) ||
    (foldersComplete !== false && !publishedLoading ? folders : undefined), [folders, folderId, foldersComplete, publishedLoading]);
  const searchableArticles = useMemo(() => visibleArticles.map(article => ({
    article,
    title: normalizeEditorialSearch(article.data.title || ''),
    filename: normalizeEditorialSearch(article.path.split('/').pop() || ''),
    concept: normalizeEditorialSearch(editorialConcept(article.data)),
    synonyms: articleSynonyms(article.data.synonyms).map(normalizeEditorialSearch),
  })), [visibleArticles]);

  const query = normalizeEditorialSearch(searchQuery);
  const filteredArticles = useMemo(() => {
    const matches: EditorialArticle[] = [];
    for (const { article, title, filename, concept, synonyms } of searchableArticles) {
      if (!selectedFolder?.articles.has(article.path)) continue;
      if (statusFilter !== 'all' && article.data.review_status !== statusFilter) continue;
      if (query && !title.includes(query) && !filename.includes(query) && !concept.includes(query) && !synonyms.some(synonym => synonym.includes(query))) continue;
      matches.push(article);
    }
    return matches;
  }, [searchableArticles, selectedFolder, statusFilter, query]);

  const searching = !missing && (Boolean(query) || statusFilter === 'published');
  const { myActiveArticles, archivedArticles } = useMemo(() => {
    const myActiveArticles: EditorialArticle[] = [];
    const archivedArticles: EditorialArticle[] = [];
    if (!searching) {
      const roles = { isEditor: isEditor && !scopedEditor, isAuthor, isReviewer, isStudentReviewer };
      for (const article of filteredArticles) {
        if (!isPublished(article) && (chief || (scopedEditor && actor && canEditEditorialMetadata(article.data, actor))
          || isArticleAssignedTo(article, currentUser, roles))) {
          myActiveArticles.push(article);
        } else {
          archivedArticles.push(article);
        }
      }
    }
    return { myActiveArticles, archivedArticles };
  }, [filteredArticles, searching, currentUser, actor, chief, scopedEditor, isEditor, isAuthor, isReviewer, isStudentReviewer]);

  const displayedArticles = searching ? filteredArticles : activeTab === 'active' ? myActiveArticles : archivedArticles;
  const showPublishedState = isEditor && (statusFilter === 'published' ||
    (statusFilter === 'all' && (searching || activeTab === 'archived')));
  const pageArticles = displayedArticles.slice(0, visibleCount);
  const canReveal = !pagination?.paused && displayedArticles.length > visibleCount;
  const shouldRefill = displayedArticles.length <= visibleCount + EDITORIAL_DISPLAY_SIZE;
  const { hasMore = false, loading = false, error = false, loadMore } = pagination ?? {};
  const draftsComplete = !hasMore && !loading && !error;
  const catalogComplete = draftsComplete && !publishedLoading && !publishedError;
  useDashboardScroll(currentUser, missing ? Boolean(missingArticles.articles) : !loading && !publishedLoading,
    !missing && hasMore && !error && displayedArticles.length < visibleCount, visibleCount > EDITORIAL_DISPLAY_SIZE, loadMore);
  const sentinel = useRef<HTMLDivElement>(null);
  const revealMore = useCallback(() => {
    if (canReveal) updateView({ visibleCount: visibleCount + EDITORIAL_DISPLAY_SIZE });
    // Refill the buffer as the last loaded cards are revealed.
    if (hasMore && !loading && !error && shouldRefill) loadMore?.();
  }, [canReveal, hasMore, loading, error, loadMore, shouldRefill, updateView, visibleCount]);

  useEffect(() => {
    if (!sentinel.current || typeof IntersectionObserver === 'undefined' || (!canReveal && (!hasMore || loading || error))) return;
    const observer = new IntersectionObserver(entries => {
      if (entries.some(entry => entry.isIntersecting)) {
        observer.disconnect();
        revealMore();
      }
    }, { rootMargin: '300px' });
    observer.observe(sentinel.current);
    return () => observer.disconnect();
  }, [revealMore, canReveal, hasMore, loading, error, visibleCount, articles.length]);

  return (
    <>
      <header className="bg-background border-b border-border px-4 sm:px-6 py-4 grid sm:grid-cols-[minmax(0,1fr)_auto] xl:grid-cols-[auto_minmax(0,1fr)_auto] items-center gap-4 xl:sticky top-0 z-10 shadow-sm">
        <div className="flex items-center gap-6">
          <div>
            <h1 className="text-xl font-bold text-foreground-strong flex items-center gap-2">
              <LayoutDashboard className="w-5 h-5 text-foreground" />
              ThaiOML Studio
            </h1>
            <p className="text-sm text-foreground-muted">Editorial Dashboard</p>
          </div>
        </div>
        
        <div className="flex flex-col sm:flex-row items-center gap-3 min-w-0 w-full sm:col-span-2 sm:order-last xl:col-span-1 xl:order-0 xl:justify-center">
          <div className="relative w-full min-w-0 sm:max-w-64">
            <Search className="w-4 h-4 absolute left-3 top-1/2 -translate-y-1/2 text-foreground-muted" />
            <input 
              type="text" 
              aria-label={missing ? 'Search missing articles' : 'Search articles'}
              placeholder={missing ? 'Search missing articles...' : 'Search articles...'}
              value={searchQuery}
              maxLength={MAX_EDITORIAL_QUERY_LENGTH}
              onChange={(e) => updateView({ searchQuery: e.target.value, visibleCount: EDITORIAL_DISPLAY_SIZE })}
              className={`${fieldStyles} pl-9`}
            />
          </div>
          {!missing && <div className="relative w-full min-w-0 sm:max-w-48 flex items-center gap-2">
            <Filter className="w-4 h-4 shrink-0 text-foreground-muted" />
            <select 
              value={statusFilter}
              onChange={(e) => updateView({ statusFilter: e.target.value, visibleCount: EDITORIAL_DISPLAY_SIZE })}
              className={classNames(fieldStyles, 'article-status')}
              data-status={statusFilter}
            >
              <option value="all">All Statuses</option>
              {ARTICLE_STATUSES.map(([value, label]) => <option key={value} value={value}>{label}</option>)}
            </select>
          </div>}
        </div>

        <div className="flex min-w-0 flex-wrap items-center gap-2 sm:justify-end">
          {actor && canUseCertificates(actor.roles) && <Link href="/studio/certificates" prefetch={false} className={buttonStyles({ variant: 'secondary' })}>
            Certificates
          </Link>}
          {canManageUsers && <Link href="/studio/users" prefetch={false} className={buttonStyles({ variant: 'secondary' })}>
            <Users className="w-4 h-4" aria-hidden="true" /> Manage Users
          </Link>}
          {actor && canManageLibraryRedirects(actor.roles) &&
            <Link href="/studio/redirects" prefetch={false} className={buttonStyles({ variant: 'secondary' })}>Redirects</Link>}
          {newArticleForm}
        </div>
      </header>

      <main className="flex-1 p-4 sm:p-6 lg:p-8 w-full max-w-7xl mx-auto flex flex-col gap-6">

      <div className="flex flex-col md:flex-row gap-6 items-start">
      {!browseOnly && <div className="w-full md:w-64 shrink-0 flex flex-col gap-4">
      <nav aria-label="Article folders" className="rounded-lg border border-border p-2 max-h-[40vh] md:max-h-[75vh] overflow-y-auto">
        <h2 className="px-2 py-1 font-semibold text-sm">Folders</h2>
        <ul>
        <FolderNavigation folder={folders} selected={selectedFolder?.id ?? folderId} showCounts={catalogComplete && foldersComplete !== false}
          onSelect={id => updateView({ folderId: id, ...(missing && { activeTab: 'active' }), visibleCount: EDITORIAL_DISPLAY_SIZE })} />
        </ul>
      </nav>
      <nav aria-label="Editorial guidelines" className="rounded-lg border border-border p-2">
        <h2 className="px-2 py-1 font-semibold text-sm">Editorial Guidelines</h2>
        <ul className="text-sm">
          <li><Link href="/guidelines/author-guideline" className="block rounded-md px-2 py-2 hover:bg-surface">Author Guideline</Link></li>
          <li><Link href="/guidelines/reviewer-guideline" className="block rounded-md px-2 py-2 hover:bg-surface">Reviewer Guideline</Link></li>
          <li><Link href="/guidelines/editor-guideline" className="block rounded-md px-2 py-2 hover:bg-surface">Editor Guideline</Link></li>
        </ul>
      </nav>
      </div>}
      <div className="flex-1 min-w-0 w-full flex flex-col gap-6">
      {recentArticles.length > 0 && <section aria-labelledby="recent-studio-articles">
        <h2 id="recent-studio-articles" className="text-sm font-semibold text-foreground-strong">Recently opened</h2>
        <ul className="mt-2 flex flex-wrap gap-x-4 gap-y-2 text-sm">
          {recentArticles.map(article => <li key={article.path}>
            <a href={articleHref(article)} target="_blank" rel="noopener" className="text-accent hover:underline wrap-anywhere">
              {article.data.title || article.path.split('/').pop()}
            </a>
          </li>)}
        </ul>
      </section>}
      <div className="border-b border-border">
        <nav aria-label="Article views" className="-mb-px flex flex-wrap gap-x-4 sm:gap-x-8">
          {([
            ...(!browseOnly ? [
              { id: 'active', label: chief || scopedEditor ? 'Active Articles' : 'My Active Articles',
                count: !missing && !searching && draftsComplete ? myActiveArticles.length : undefined },
              { id: 'archived', label: isEditor ? 'Other Drafts & Published Articles' : 'Other Drafts',
                count: !missing && !searching && catalogComplete ? archivedArticles.length : undefined },
            ] as const : []),
            { id: 'missing', label: 'Missing Articles' },
          ] as const).map(tab => {
            const selected = (missing ? 'missing' : activeTab) === tab.id;
            return <button key={tab.id} type="button" aria-pressed={selected}
              onClick={() => updateView({ activeTab: tab.id, visibleCount: EDITORIAL_DISPLAY_SIZE })}
              className={classNames('min-w-0 py-3 px-1 border-b-2 font-medium text-sm',
                selected ? 'border-accent text-accent' : 'border-transparent text-foreground-muted hover:text-foreground hover:border-border')}>
              {tab.label}
              {'count' in tab && tab.count !== undefined && <span className={classNames(
                'ml-2 inline-block py-0.5 px-2.5 rounded-full text-xs font-medium bg-surface',
                selected ? 'text-accent' : 'text-foreground-strong',
              )}>{tab.count}</span>}
            </button>;
          })}
        </nav>
      </div>

      {missing ? <MissingArticles {...missingArticles} query={query} visibleCount={visibleCount} canPitch={Boolean(newArticleForm)}
        revealMore={() => updateView({ visibleCount: visibleCount + EDITORIAL_DISPLAY_SIZE })} /> : <>
      {searching && <h2 className="font-semibold text-foreground-strong">{query ? 'Search results' : 'Published articles'}</h2>}
      <div className="grid grid-cols-1 lg:grid-cols-2 xl:grid-cols-3 gap-6">
        {displayedArticles.length === 0 && !hasMore && !error && !(showPublishedState && (publishedLoading || publishedError)) && <p className="text-sm text-foreground-muted italic col-span-full">No articles found.</p>}
        {pageArticles.map(article => <ArticleCard key={article.path} article={article} currentUser={currentUser} />)}
      </div>
      <div ref={sentinel} className="flex flex-col items-center gap-2 text-sm text-foreground-muted" aria-live="polite">
        {hasMore && !error && <span>Totals appear after all articles load.</span>}
        {displayedArticles.length > 0 && <span>Showing {pageArticles.length}{(showPublishedState ? catalogComplete : draftsComplete) ? ` of ${displayedArticles.length}` : ''} articles</span>}
        {loading && <span>Loading more articles…</span>}
        {showPublishedState && publishedLoading && <span>Loading published articles…</span>}
        {showPublishedState && publishedError && <span>Unable to load published articles. <button type="button" className="text-accent underline" onClick={() => window.location.reload()}>Reload dashboard</button></span>}
        {error && <span>Unable to load articles. <button type="button" className="text-accent underline" onClick={() => window.location.reload()}>Reload dashboard</button></span>}
        {(canReveal || (hasMore && !loading && !error)) && <button type="button" className="rounded-md border border-border px-3 py-2" onClick={revealMore}>Load more</button>}
      </div>
      </>}
      </div>
      </div>
      </main>
    </>
  );
}
