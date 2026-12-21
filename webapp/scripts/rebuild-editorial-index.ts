import { execFileSync } from 'node:child_process';
import { mkdirSync, readdirSync, unlinkSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { buildEditorialDashboards, buildEditorialIndex, indexShardAccess, indexShardStatuses, scopedDashboardPath, type DraftTree } from '../src/lib/editorial-index-build';
import { EDITORIAL_BATCH_SIZE } from '../src/lib/editorial';
import { assignedDashboardDirectory, assignedDashboardPath, dashboardPath, draftFilename, editorialDirectory, indexDirectory, indexJson, manifestPath, parseManifest, parseShard, scopedDashboardDirectory, scopedDashboardFields, shardPath, type IndexEntry } from '../src/lib/editorial-index';
import { gitBlobSha } from '../src/lib/git-blob';

async function main() {
  const checkout = process.argv[2];
  if (!checkout) throw new Error('Provide the path to the private editorial checkout.');
  const cwd = resolve(checkout);
  const git = (...args: string[]) => execFileSync('git', args, { cwd, encoding: 'utf8' });
  const head = git('rev-parse', 'HEAD').trim();
  const entry = git('ls-tree', head, '--', editorialDirectory).trim();
  const match = /^040000 tree ([a-f0-9]{40})\t/.exec(entry);
  const tree: DraftTree = { oid: match?.[1] ?? null, files: [] };
  if (tree.oid) {
    for (const record of git('ls-tree', '-z', tree.oid).split('\0')) {
      const file = /^100644 blob ([a-f0-9]{40})\t([^\n]+)$/.exec(record);
      if (file && draftFilename.test(file[2])) tree.files.push({ oid: file[1], name: file[2] });
    }
  }

  // Reuse the verified shards that Studio writes with each draft change.
  const indexFiles = new Map(git('ls-tree', '-r', '-z', head, '--', indexDirectory).split('\0').flatMap(record => {
    const file = /^100644 blob ([a-f0-9]{40})\t([^\n]+)$/.exec(record);
    return file ? [[file[2], file[1]] as const] : [];
  }));
  const manifestOid = indexFiles.get(manifestPath);
  const manifest = manifestOid ? parseManifest(git('cat-file', 'blob', manifestOid)) : null;
  const current = manifest?.search && manifest.concepts && manifest.tree === tree.oid && manifest.count === tree.files.length &&
    manifest.shards.every((oid, page) => indexFiles.get(shardPath(page)) === oid) &&
    [...indexFiles.keys()].filter(path => /^\d{3,}\.json$/.test(path.slice(indexDirectory.length + 1))).length === manifest.shards.length
    ? manifest : null;
  const scoped = current?.scopedDashboards;
  const scopedCurrent = scoped && scopedDashboardFields.every(field =>
    Object.entries(scoped[field]).every(([label, oid]) => indexFiles.get(scopedDashboardPath(field, label)) === oid));
  if (scopedCurrent && current?.dashboardFormat === 1 && current.dashboard && indexFiles.get(dashboardPath) === current.dashboard && current.assignedDashboards && current.shardAccess && current.shardStatuses &&
    Object.entries(current.assignedDashboards).every(([username, snapshots]) =>
      Object.entries(snapshots).every(([mask, oid]) => indexFiles.get(assignedDashboardPath(username, Number(mask))) === oid))) return;

  const changes = current ? [] : await buildEditorialIndex(tree, async files => files.map(file => git('cat-file', 'blob', file.oid)));
  const updated = current ?? parseManifest(changes.at(-1)?.content ?? null);
  if (!updated) throw new Error('Could not generate the editorial manifest.');
  const changed = new Map(changes.map(({ path, content }) => [path, content]));
  const summaries: IndexEntry[] = [];
  const shardAccess = [];
  const shardStatuses = [];
  for (const [page, oid] of updated.shards.entries()) {
    const text = changed.get(shardPath(page)) ?? git('cat-file', 'blob', oid);
    const offset = page * EDITORIAL_BATCH_SIZE;
    const entries = parseShard(text, Math.min(EDITORIAL_BATCH_SIZE, updated.count - offset));
    if (!entries || gitBlobSha(Buffer.from(text)) !== oid ||
      entries.some((entry, i) => entry.path !== `${editorialDirectory}/${tree.files[offset + i].name}`)) {
      throw new Error('Could not verify the dashboard metadata shard.');
    }
    summaries.push(...entries);
    shardAccess.push(indexShardAccess(entries));
    shardStatuses.push(indexShardStatuses(entries));
  }
  const { files, dashboard, assignedDashboards, scopedDashboards } = buildEditorialDashboards(summaries, updated.shards);
  for (const [path, content] of files) changed.set(path, content);
  changed.set(manifestPath, indexJson({ ...updated, dashboard, assignedDashboards, scopedDashboards, shardAccess, shardStatuses, dashboardFormat: 1 }));

  if (git('rev-parse', 'HEAD').trim() !== head) throw new Error('The editorial checkout changed during generation.');
  const directory = join(cwd, indexDirectory);
  mkdirSync(directory, { recursive: true });
  for (const [path, text] of changed) {
    if (text === null) continue;
    const file = join(cwd, path);
    mkdirSync(dirname(file), { recursive: true });
    writeFileSync(file, text);
  }
  for (const path of indexFiles.keys()) {
    if ((path.startsWith(`${assignedDashboardDirectory}/`) || path.startsWith(`${scopedDashboardDirectory}/`)) && !files.has(path)) unlinkSync(join(cwd, path));
  }
  const shards = new Set(updated.shards.map((_, page) => shardPath(page)));
  for (const file of readdirSync(directory)) {
    if (/^\d{3,}\.json$/.test(file) && !shards.has(`${indexDirectory}/${file}`)) unlinkSync(join(directory, file));
  }
}

main().catch(error => {
  console.error(error instanceof Error ? error.message : 'Editorial index generation failed.');
  process.exitCode = 1;
});
