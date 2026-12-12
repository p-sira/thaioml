import { listEditorialArticles } from '@/app/actions/github';
import DashboardClient from './DashboardClient';
import NewArticleForm from './NewArticleForm';
import { requireEditorialUser } from '@/lib/auth';
export default async function EditorialDashboardPage() {
  const { user, isAdmin, isEditor, isAuthor, isReviewer, isStudentReviewer } = await requireEditorialUser();

  const articles = await listEditorialArticles();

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
