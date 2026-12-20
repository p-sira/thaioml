import { auth } from '@clerk/nextjs/server';
import { articleConceptCoverage } from '@/lib/editorial-dashboard';
import type { TerminologyIndex } from '@/lib/terminology';
import terminology from '../../../../../.source/terminology.json';

const headers = { 'Cache-Control': 'private, no-store' };

export async function GET() {
  try {
    if (process.env.NEXT_PUBLIC_CLERK_ENABLED === 'false' || !(await auth()).userId) {
      return new Response(null, { status: 401, headers });
    }
    const covered = await articleConceptCoverage();
    const articles = Object.values(terminology as TerminologyIndex)
      .filter(concept => !concept.article && !covered.has(concept.id))
      .map(({ id, label, references }) => ({ id, label, referenceCount: references.length }))
      .sort((a, b) => a.label.localeCompare(b.label) || a.id.localeCompare(b.id));
    return Response.json(articles, { headers });
  } catch (error) {
    console.error('Studio missing articles load failed', error instanceof Error ? error.message : 'Unknown error');
    return new Response(null, { status: 503, headers });
  }
}
