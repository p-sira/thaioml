import Editor from '@/components/cms/Editor';
import { getMarkdownFile } from '@/lib/studio-github';
import Link from 'next/link';
import { ArrowLeft } from 'lucide-react';
import { clerkClient } from '@clerk/nextjs/server';
import { requireEditorialUser } from '@/lib/auth';
import { ArticleInputError } from '@/lib/article-input-error';
import { readArticleFrontmatter } from '@/lib/article-frontmatter';
import { stringifyArticleDocument } from '@/lib/article-document';
import { notFound, redirect } from 'next/navigation';
import { isArticleAssignedTo } from '@/lib/editorial';
import { canEditEditorialMetadata, canOverrideEditorialStage, editorialActor, newEditorialArticleLabels } from '@/lib/editorial-access';
import publications from '../../../../.source/article-publications.json';
import publishedArticles from '../../../../public/studio-articles.json';
import type { ArticlePublication } from '@/lib/article-publication';
import { RecordStudioVisit } from '../studio-history';
import { studioArticleFilePath } from '@/lib/studio-article-route';

const publishedCatalog = publishedArticles as readonly { path: string; data: Parameters<typeof canEditEditorialMetadata>[0] }[];

async function activeAuthorCanEdit(content: string, currentUserId: string) {
  const { data } = readArticleFrontmatter(content);
  const activeAuthor = data.active_author;

  if (
    typeof activeAuthor !== 'string'
    || !activeAuthor
    || activeAuthor === currentUserId
  ) {
    return false;
  }

  try {
    const client = await clerkClient();
    const user = await client.users.getUser(activeAuthor);
    return editorialActor(activeAuthor, user.publicMetadata).roles.includes('author');
  } catch (error) {
    console.error('Unable to verify active author permissions:', error);
    return false;
  }
}

export default async function EditorRoute({ 
  params,
  searchParams,
}: { 
  params: Promise<{ slug: string[] }>,
  searchParams: Promise<{ [key: string]: string | string[] | undefined }>
}) {
  const { user, isEditor: hasEditorRole, isAuthor, isReviewer, isStudentReviewer } = await requireEditorialUser();

  const resolvedParams = await params;
  const resolvedSearchParams = await searchParams;
  
  const filePath = studioArticleFilePath(resolvedParams.slug);
  if (!filePath) notFound();

  const actor = editorialActor(user.id, user.publicMetadata);
  const followingLink = resolvedSearchParams.linked === '1';
  const revising = !followingLink && resolvedSearchParams.revise === '1';
  const publishedPath = filePath.replace(/^editorial\//, 'articles/');
  const published = revising && hasEditorRole && publishedCatalog
    .find(article => article.path === publishedPath && canEditEditorialMetadata(article.data, actor));
  const unavailable = () => {
    if (followingLink) {
      const query = new URLSearchParams();
      for (const [key, value] of Object.entries(resolvedSearchParams)) {
        if (key === 'linked' || value === undefined) continue;
        for (const item of Array.isArray(value) ? value : [value]) query.append(key, item);
      }
      redirect(`/${publishedPath.replace(/\.md$/, '')}${query.size ? `?${query}` : ''}`);
    }
    if (!published) notFound();
    return (
      <main className="mx-auto max-w-xl space-y-4 p-8 text-foreground">
        <h1 className="text-xl font-semibold">Revision unavailable</h1>
        <p>Studio couldn’t open this article for revision.</p>
        <nav aria-label="Article navigation" className="flex flex-wrap gap-4">
          <Link href={`/${published.path.replace(/\.md$/, '')}`} className="text-accent underline">View published article</Link>
          <Link href="/studio" className="text-accent underline">&lt; Back to Studio</Link>
        </nav>
      </main>
    );
  };

  const source = await getMarkdownFile(filePath).catch(error => {
    if (!published || (error instanceof ArticleInputError && (error.httpStatus === 401 || error.httpStatus === 403))) throw error;
    return null;
  });
  if (!source || source.forbidden || (followingLink && (!source.isStaged || source.content === null))) return unavailable();
  const { sha, isStaged } = source;
  let content = source.content;
  
  if (content === null) {
    const labels = newEditorialArticleLabels(actor);
    if (revising || labels === null) return unavailable();
    // Generate boilerplate for new files
    const requestedTitle = resolvedSearchParams.title;
    const requestedSnomedId = resolvedSearchParams.snomed_id;
    const title = (Array.isArray(requestedTitle) ? requestedTitle[0] : requestedTitle)
      || filePath.split('/').pop()?.replace('.md', '')
      || 'New Article';
    const snomedId = (Array.isArray(requestedSnomedId) ? requestedSnomedId[0] : requestedSnomedId) || '';

    content = stringifyArticleDocument('Begin writing your article here...\n', {
      ...labels,
      title,
      snomed_id: snomedId,
      abstract: '',
      review_status: 'pitch',
      assigned_editor: '',
      assigned_reviewers: [],
      assigned_student_reviewers: [],
      active_author: user.id,
      contributor_names: { [user.id]: user.fullName || user.username || 'Contributor' },
      authors: [],
      editors: [],
      student_reviewers: [],
      reviewers: [],
      review_history: [],
    });
  }

  const data = readArticleFrontmatter(content).data;
  const isEditor = canEditEditorialMetadata(data, actor);
  if (!isEditor && (sha && !isStaged || !isArticleAssignedTo({ path: filePath, data }, actor.userId, { isAuthor, isEditor, isReviewer, isStudentReviewer }))) return unavailable();

  const currentAuthor = {
    id: user.id,
    username: user.username?.toLowerCase() || user.firstName?.toLowerCase() || 'anonymous',
    name: user.firstName
      ? `${user.firstName} ${user.lastName || ''}`.trim()
      : user.username || 'Anonymous User',
    avatar: user.imageUrl || '',
    role: isEditor ? 'editor' : isAuthor ? 'author' : isReviewer ? 'reviewer' : 'student_reviewer',
  };
  const showActiveAuthorWarning = isStaged && data.review_status === 'drafting'
    && await activeAuthorCanEdit(content, currentAuthor.id);

  return (
    <div className="flex flex-col min-w-0 bg-background">
      <RecordStudioVisit userId={user.id} path={filePath} />
      <header className="bg-background border-b border-border px-3 sm:px-6 py-3 flex items-center justify-between">
        <div className="flex items-center gap-3 min-w-0">
          <Link href="/studio" aria-label="Back to Studio" className="p-2 text-foreground-muted hover:text-foreground hover:bg-surface rounded-md transition shrink-0">
            <ArrowLeft className="w-5 h-5" />
          </Link>
          <div className="min-w-0">
            <h1 className="text-lg font-semibold text-foreground-strong">ThaiOML Studio</h1>
            <p className="text-xs sm:text-sm text-foreground-muted truncate" title={filePath}>Editing: {filePath}</p>
          </div>
        </div>
      </header>
      
      <section aria-label="Article workspace" className="flex-1 min-w-0 p-2 sm:p-4 lg:p-6 max-w-[96rem] w-full mx-auto">
        <Editor
          key={`${user.id}:${filePath}`}
          initialContent={content}
          initialSha={sha}
          initialPublishedSha={source.publishedSha}
          initialMediaRevision={source.mediaRevision}
          initialIsStaged={isStaged}
          publication={(publications as Record<string, ArticlePublication>)[filePath.replace(/^editorial\//, '')]}
          filePath={filePath}
          isEditor={isEditor}
          actor={actor}
          canOverrideStage={canOverrideEditorialStage(actor.roles)}
          isAuthor={isAuthor}
          isReviewer={isReviewer}
          isStudentReviewer={isStudentReviewer}
          currentUser={currentAuthor}
          showActiveAuthorWarning={showActiveAuthorWarning}
        />
      </section>
    </div>
  );
}
