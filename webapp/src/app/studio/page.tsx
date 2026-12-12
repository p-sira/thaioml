import DashboardLoader from './DashboardLoader';
import NewArticleForm from './NewArticleForm';
import { getEditorialPermissions, requireUser } from '@/lib/auth';
import AccessRestricted from './AccessRestricted';
export default async function EditorialDashboardPage() {
  const permissions = getEditorialPermissions(await requireUser('/studio'));
  if (!permissions) return <AccessRestricted />;
  const { user, isAdmin, isEditor, isAuthor, isReviewer, isStudentReviewer } = permissions;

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
