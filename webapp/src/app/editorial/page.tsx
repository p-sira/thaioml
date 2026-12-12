import DashboardLoader from './DashboardLoader';
import NewArticleForm from './NewArticleForm';
import { requireEditorialUser } from '@/lib/auth';
export default async function EditorialDashboardPage() {
  const { user, isAdmin, isEditor, isAuthor, isReviewer, isStudentReviewer } = await requireEditorialUser();

  return (
    <div className="min-h-screen flex flex-col bg-background">
      <DashboardLoader
        key={user.id}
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
