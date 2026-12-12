import { currentUser } from '@clerk/nextjs/server';
import { loadEditorialBatch } from '@/lib/editorial-dashboard';
import { gitOid } from '@/lib/editorial-index';
import { isEditorialRole, rolesFromMetadata } from '@/lib/editorial-access';

const headers = { 'Cache-Control': 'private, no-store' };

export async function GET(request: Request) {
  const user = await currentUser();
  if (!user) return new Response(null, { status: 401, headers });
  const roles = rolesFromMetadata(user.publicMetadata);
  if (!user.username || !roles.some(isEditorialRole)) return new Response(null, { status: 403, headers });

  const params = new URL(request.url).searchParams;
  const tree = params.get('tree');
  const rawOffset = params.get('offset');
  const offset = Number(rawOffset);
  if ((tree !== null || rawOffset !== null) && (!tree || !gitOid.test(tree) ||
    !rawOffset || !/^\d+$/.test(rawOffset) || !Number.isSafeInteger(offset))) {
    return new Response(null, { status: 400, headers });
  }

  try {
    const batch = await loadEditorialBatch({ username: user.username, roles }, tree ? { tree, offset } : null);
    return batch ? Response.json(batch, { headers }) : new Response(null, { status: 409, headers });
  } catch (error) {
    console.error('Studio dashboard load failed', error);
    return new Response(null, { status: 502, headers });
  }
}
