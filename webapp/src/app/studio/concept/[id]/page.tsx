import Link from 'next/link';
import { notFound, redirect } from 'next/navigation';
import { requireEditorialUser } from '@/lib/auth';
import { editorialActor } from '@/lib/editorial-access';
import { findEditorialConcept } from '@/lib/editorial-concept';
import { redirectDestination } from '@/lib/library-redirects';
import { conceptId, type TerminologyIndex } from '@/lib/terminology';
import terminology from '../../../../../.source/terminology.json';
import aliases from '../../../../../.source/concept-redirects.json';
import { studioArticleHref } from '@/lib/studio-article-route';

export default async function StudioConcept({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  if (conceptId(id) !== id) notFound();
  const { user } = await requireEditorialUser(`/studio/concept/${id}`);
  let path: string | undefined;
  let unavailable = false;
  try {
    const actor = editorialActor(user.id, user.publicMetadata);
    const alias = aliases.find(rule => rule.from === id);
    path = alias ? await findEditorialConcept(redirectDestination(alias.to).target, actor) : undefined;
    path ??= await findEditorialConcept(id, actor);
  } catch (error) {
    console.error('Studio concept lookup failed', error instanceof Error ? error.message : 'Unknown error');
    unavailable = true;
  }
  if (path) redirect(studioArticleHref(path));

  const concept = (terminology as TerminologyIndex)[id];
  if (concept?.article) redirect(concept.article);
  if (concept && !unavailable) redirect(`/stub/${id}`);

  return (
    <main className="mx-auto max-w-xl p-8 space-y-4 text-foreground">
      <h1 className="text-xl font-semibold">SNOMED CT {id}</h1>
      <p>{unavailable ? 'The editorial index is temporarily unavailable. Please try again.' : 'No accessible ThaiOML article was found for this concept.'}</p>
      <Link href="/studio" className="text-accent underline">&lt; Back to Studio</Link>
    </main>
  );
}
