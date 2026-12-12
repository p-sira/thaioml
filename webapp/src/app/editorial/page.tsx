import { listMarkdownFiles, getMarkdownFile } from '@/app/actions/github';
import matter from 'gray-matter';
import DashboardClient from './DashboardClient';
import NewArticleForm from './NewArticleForm';
import { requireEditorialUser } from '@/lib/auth';
import type { EditorialArticle } from '@/lib/editorial';

// Fetch each authorized draft and its frontmatter.
async function getFileWithFrontmatter(filePath: string) {
  const { content } = await getMarkdownFile(filePath);
  if (!content) return null;
  return { path: filePath, data: matter(content).data };
}

export default async function EditorialDashboardPage() {
  const { user, isAdmin, isEditor, isAuthor, isReviewer, isStudentReviewer } = await requireEditorialUser();

  const { files } = await listMarkdownFiles('webapp/content/docs/editorial');
  const articlesData = await Promise.all(files.map(file => getFileWithFrontmatter(file.path)));
  const articles = articlesData.filter((article): article is EditorialArticle => article !== null);

  return (
    <div className="min-h-screen flex flex-col bg-background">
      <DashboardClient 
        articles={articles}
        currentUser={user.username || ''} 
        isAdmin={isAdmin}
        isEditor={isEditor}
        isAuthor={isAuthor}
        isReviewer={isReviewer}
        isStudentReviewer={isStudentReviewer}
        newArticleForm={isEditor || isAuthor ? <NewArticleForm /> : undefined}
      />
    </div>
  );
}
