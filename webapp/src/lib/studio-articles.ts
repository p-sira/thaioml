import { loadEditorialBatch } from './editorial-dashboard';
import { ARTICLE_STATUSES, EDITORIAL_BATCH_SIZE } from './editorial';
import { dashboardBlobHeader, studioRevision } from './studio-index-protocol';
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
    const status = params.get('status');
    if (status !== null && !ARTICLE_STATUSES.some(([value]) => value === status)) {
      return new Response(null, { status: 400, headers });
    }
    const filtering = Boolean(search || status);
    const tree = params.get('tree');
    const rawOffset = params.get('offset');
    const offset = Number(rawOffset);
    if ((tree !== null || rawOffset !== null) && (!tree || !gitOid.test(tree) ||
      !rawOffset || !/^\d+$/.test(rawOffset) || !Number.isSafeInteger(offset))) {
      return new Response(null, { status: 400, headers });
    }

    const revision = request.headers.get('X-Studio-Revision');
    const dashboardBlob = request.headers.get(dashboardBlobHeader);
    const rawSkip = filtering ? request.headers.get('X-Studio-Skip') : null;
    if ((revision !== null && !studioRevision.test(revision)) ||
      (filtering && offset % EDITORIAL_BATCH_SIZE !== 0) ||
      (rawSkip !== null && (rawSkip.length > 4096 || !/^\d+(,\d+)*$/.test(rawSkip)))) {
      return new Response(null, { status: 400, headers });
    }
    const skip = new Set(rawSkip?.split(',').map(Number).filter(Number.isSafeInteger));
    const batch = await loadEditorialBatch(actor, tree ? { tree, offset } : null, search, params.get('paged') === '1', {
      revision, differential: request.headers.get('X-Studio-Shards') === '1', skip,
      preferSnapshot: request.headers.get('X-Studio-Snapshot') === '1',
      ...(dashboardBlob && gitOid.test(dashboardBlob) && { dashboardBlob }),
    }, status ?? undefined);
    if (batch && 'dashboard' in batch) {
      return new Response(batch.dashboard, { headers: {
        ...headers, 'X-Studio-Revision': batch.revision, 'Content-Type': 'application/json',
        ...(batch.dashboardBlob && { [dashboardBlobHeader]: batch.dashboardBlob }),
      } });
    }
    if (batch && 'liveTree' in batch) {
      const query = new URLSearchParams({ tree: batch.liveTree, offset: '0' });
      return new Response(null, { status: 307, headers: { ...headers, Location: `/api/studio/articles?${query}` } });
    }
    if (!batch) return new Response(null, { status: 409, headers });
    const { revision: current, shard, shardOffset, ...data } = batch;
    const privateHeaders = {
      ...headers, 'X-Studio-Revision': current,
      ...(shard && { 'X-Studio-Shard': shard, 'X-Studio-Offset': String(shardOffset) }),
    };
    if ('unchanged' in data) return new Response(null, { status: 204, headers: privateHeaders });
    return Response.json(data, { headers: privateHeaders });
  } catch (error) {
    console.error('Studio dashboard load failed', error instanceof Error ? error.message : 'Unknown error');
    return new Response(null, { status: 502, headers });
  }
}
