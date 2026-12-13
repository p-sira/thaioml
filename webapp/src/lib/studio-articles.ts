import { loadEditorialBatch } from './editorial-dashboard';
import { MAX_EDITORIAL_QUERY_LENGTH, normalizeEditorialSearch } from './editorial-search';
import { gitOid } from './editorial-index';
import { editorialActor, isEditorialRole } from './editorial-access';

const headers = { 'Cache-Control': 'private, no-store' };

type Viewer = { id: string; publicMetadata: Parameters<typeof editorialActor>[1] };

export async function studioArticles(request: Request, currentUser: () => Promise<Viewer | null>) {
  try {
    const user = await currentUser();
    if (!user) return new Response(null, { status: 401, headers });
    const actor = editorialActor(user.id, user.publicMetadata);
    if (!actor.roles.some(isEditorialRole)) return new Response(null, { status: 403, headers });

    const params = new URL(request.url).searchParams;
    const query = params.get('q') ?? '';
    if (query.length > MAX_EDITORIAL_QUERY_LENGTH) return new Response(null, { status: 400, headers });
    const search = normalizeEditorialSearch(query);
    const tree = params.get('tree');
    const rawOffset = params.get('offset');
    const offset = Number(rawOffset);
    if ((tree !== null || rawOffset !== null) && (!tree || !gitOid.test(tree) ||
      !rawOffset || !/^\d+$/.test(rawOffset) || !Number.isSafeInteger(offset))) {
      return new Response(null, { status: 400, headers });
    }

    const batch = await loadEditorialBatch(actor, tree ? { tree, offset } : null, search, params.get('paged') === '1');
    if (batch && 'dashboard' in batch) {
      return new Response(batch.dashboard, { headers: { ...headers, 'Content-Type': 'application/json' } });
    }
    if (batch && 'refreshing' in batch) return new Response(null, { status: 503, headers });
    if (batch && 'liveTree' in batch) {
      const query = new URLSearchParams({ tree: batch.liveTree, offset: '0' });
      return new Response(null, { status: 307, headers: { ...headers, Location: `/api/studio/articles?${query}` } });
    }
    return batch ? Response.json(batch, { headers }) : new Response(null, { status: 409, headers });
  } catch (error) {
    console.error('Studio dashboard load failed', error instanceof Error ? error.message : 'Unknown error');
    return new Response(null, { status: 502, headers });
  }
}
