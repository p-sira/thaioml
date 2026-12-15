import type { EditorialBatch } from './editorial';

export const studioRevision = /^[a-f0-9]{64}\.[a-f0-9]{64}$/;
export const dashboardBlobHeader = 'X-Studio-Dashboard-Blob';
export type DashboardSnapshotPatch = Pick<EditorialBatch, 'articles' | 'collections'> & { removed: string[] };
