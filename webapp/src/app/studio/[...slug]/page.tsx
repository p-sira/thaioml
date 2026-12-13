import Editor from '@/components/cms/Editor';
import { getMarkdownFile } from '@/lib/studio-github';
import Link from 'next/link';
import { ArrowLeft } from 'lucide-react';
import { clerkClient } from '@clerk/nextjs/server';
import { requireEditorialUser } from '@/lib/auth';
import { readArticleFrontmatter } from '@/lib/article-frontmatter';
import { stringifyArticleDocument } from '@/lib/article-document';
import { notFound } from 'next/navigation';
import { isArticleAssignedTo } from '@/lib/editorial';
import { canEditEditorialMetadata, canOverrideEditorialStage, editorialActor } from '@/lib/editorial-access';
import publications from '../../../../.source/article-publications.json';
import type { ArticlePublication } from '@/lib/article-publication';
import { RecordStudioVisit } from '../studio-history';
import { studioArticleFilePath } from '@/lib/studio-article-route';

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
    const actor = editorialActor(activeAuthor, user.publicMetadata);
    return actor.roles.includes('author') || canEditEditorialMetadata(data, actor);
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

  const source = await getMarkdownFile(filePath);
  if (source.forbidden) notFound();
  const { sha, isStaged } = source;
  let content = source.content;
  
  if (content === null) {
    if (resolvedSearchParams.revise === '1' || (!isAuthor && !hasEditorRole)) notFound();
    // Generate boilerplate for new files
    const requestedTitle = resolvedSearchParams.title;
    const requestedSnomedId = resolvedSearchParams.snomed_id;
    const title = (Array.isArray(requestedTitle) ? requestedTitle[0] : requestedTitle)
      || filePath.split('/').pop()?.replace('.md', '')
      || 'New Article';
    const snomedId = (Array.isArray(requestedSnomedId) ? requestedSnomedId[0] : requestedSnomedId) || '';

    content = stringifyArticleDocument(`# ${title}\n\nBegin writing your article here...\n`, {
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

  const actor = editorialActor(user.id, user.publicMetadata);
  const data = readArticleFrontmatter(content).data;
  const isEditor = sha ? canEditEditorialMetadata(data, actor) : hasEditorRole;
  if (!isEditor && (sha && !isStaged || !isArticleAssignedTo({ path: filePath, data }, actor.userId, { isAuthor, isEditor, isReviewer, isStudentReviewer }))) notFound();

  const currentAuthor = {
    id: user.id,
    username: user.username?.toLowerCase() || user.firstName?.toLowerCase() || 'anonymous',
    name: user.firstName
      ? `${user.firstName} ${user.lastName || ''}`.trim()
      : user.username || 'Anonymous User',
    avatar: user.imageUrl || '',
    role: isEditor ? 'editor' : isAuthor ? 'author' : isReviewer ? 'reviewer' : 'student_reviewer',
  };
  const showActiveAuthorWarning = await activeAuthorCanEdit(
    content,
    currentAuthor.id,
  );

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
          initialIsStaged={isStaged}
          publication={(publications as Record<string, ArticlePublication>)[filePath.replace(/^editorial\//, '')]}
          filePath={filePath}
          isEditor={isEditor}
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
