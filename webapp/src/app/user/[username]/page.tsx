import { clerkClient, User } from '@clerk/nextjs/server';
import { notFound } from 'next/navigation';
import Link from 'next/link';
import { Archive } from 'lucide-react';
import { getArticleCredits } from '@/lib/article-credits';
import { source } from '@/lib/source';

export default async function UserProfilePage({ params }: { params: Promise<{ username: string }> }) {
  const { username } = await params;
  
  if (!username) {
    notFound();
  }
  
  const client = await clerkClient();
  let users: User[] = [];
  
  if (username.startsWith('user_')) {
    try {
      const user = await client.users.getUser(username);
      if (user) users = [user];
    } catch {
      // User not found by ID
    }
  }
  if (!users.length) {
    const response = await client.users.getUserList({ username: [username] });
    users = response.data || response;
  }
  
  if (!users || users.length === 0) {
    notFound();
  }
  
  const user = users[0];
  const name = `${user.firstName || ''} ${user.lastName || ''}`.trim() || user.username || 'Unknown';
  
  // Use the compiled library metadata, which is also available on Workers.
  const hasCredit = (names: string[]) => names.some(name => name.toLowerCase() === user.username?.toLowerCase());
  const contributedArticles = source.getPages()
    .filter(page => page.url.startsWith('/articles/'))
    .flatMap(page => {
      const credits = getArticleCredits(page.data);
      const roles = [
        ['Author', credits.authors],
        ['Student reviewer', credits.student_reviewers],
        ['Reviewer', credits.reviewers],
        ['Editor', credits.editors],
      ] as const;
      const completed = roles.filter(([, names]) => hasCredit(names)).map(([role]) => role);
      return completed.length ? [{ url: page.url, title: page.data.title, roles: completed, type: page.data.type }] : [];
    });
  
  return (
    <div className="min-h-screen p-8 max-w-4xl mx-auto pt-12">
      <div className="flex flex-col md:flex-row md:items-center gap-8 mb-16 bg-card border rounded-2xl p-8 shadow-sm">
        {user.imageUrl ? (
          <img src={user.imageUrl} alt={name} className="w-32 h-32 md:w-40 md:h-40 rounded-full border-4 border-primary/20 shadow-md object-cover" />
        ) : (
          <div className="w-32 h-32 md:w-40 md:h-40 rounded-full bg-secondary text-secondary-foreground flex items-center justify-center text-4xl font-bold shadow-sm">
            {name.charAt(0).toUpperCase()}
          </div>
        )}
        <div className="flex-1">
          <h1 className="text-4xl md:text-5xl font-extrabold text-foreground tracking-tight">{name}</h1>
          <p className="text-xl text-muted-foreground mt-2 font-medium">@{user.username}</p>
          <div className="mt-4 flex gap-3">
            <span className="inline-flex items-center rounded-md bg-primary/10 px-2.5 py-0.5 text-sm font-medium text-primary">
              {contributedArticles.length} Contributions
            </span>
          </div>
        </div>
      </div>
      
      <div>
        <h2 className="text-2xl font-semibold mb-6 border-b pb-4 flex items-center gap-2">
          <Archive className="w-6 h-6 text-primary" />
          Article Contributions
        </h2>
        
        {contributedArticles.length === 0 ? (
          <div className="text-center py-12 bg-muted/30 rounded-xl border border-dashed">
            <p className="text-muted-foreground text-lg">No contributions found for this user.</p>
          </div>
        ) : (
          <div className="grid gap-5 md:grid-cols-2">
            {contributedArticles.map((article) => (
              <Link
                key={article.url}
                href={article.url}
                className="group block p-6 border rounded-xl shadow-sm hover:shadow-md transition-all hover:-translate-y-1 bg-card hover:border-primary/50 text-card-foreground"
              >
                <div className="flex flex-wrap gap-2 mb-4">
                  {article.roles.map(role => (
                    <span key={role} className="px-2.5 py-1 bg-secondary text-secondary-foreground text-xs rounded-full font-semibold shadow-sm">
                      {role}
                    </span>
                  ))}
                  {article.type && (
                    <span className="px-2.5 py-1 border text-xs rounded-full text-muted-foreground uppercase tracking-wider font-medium">
                      {article.type}
                    </span>
                  )}
                </div>
                <h3 className="text-xl font-bold group-hover:text-primary transition-colors line-clamp-2">
                  {article.title}
                </h3>
              </Link>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}
