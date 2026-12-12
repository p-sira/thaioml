import { currentUser } from '@clerk/nextjs/server';
import { studioArticles } from '@/lib/studio-articles';

export function GET(request: Request) {
  return studioArticles(request, currentUser);
}
