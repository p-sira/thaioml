import { execFileSync } from 'node:child_process';
import { mkdirSync, readdirSync, unlinkSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { buildEditorialIndex, type DraftTree } from '../src/lib/editorial-index-build';
import { draftFilename, editorialDirectory, indexDirectory, manifestPath, parseManifest, shardPath } from '../src/lib/editorial-index';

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

  // Studio commits already contain a complete index. Avoid reopening drafts
  // when a workflow run follows a Studio write.
  const indexFiles = new Map(git('ls-tree', '-r', '-z', head, '--', indexDirectory).split('\0').flatMap(record => {
    const file = /^100644 blob ([a-f0-9]{40})\t([^\n]+)$/.exec(record);
    return file ? [[file[2], file[1]] as const] : [];
  }));
  const manifestOid = indexFiles.get(manifestPath);
  const manifest = manifestOid ? parseManifest(git('cat-file', 'blob', manifestOid)) : null;
  if (manifest?.concepts && manifest.tree === tree.oid && manifest.count === tree.files.length &&
    manifest.shards.every((oid, page) => indexFiles.get(shardPath(page)) === oid) &&
    [...indexFiles.keys()].filter(path => /^\d{3,}\.json$/.test(path.slice(indexDirectory.length + 1))).length === manifest.shards.length) return;

  const changes = await buildEditorialIndex(tree, async files => files.map(file => git('cat-file', 'blob', file.oid)));
  if (git('rev-parse', 'HEAD').trim() !== head) throw new Error('The editorial checkout changed during generation.');
  const directory = join(cwd, indexDirectory);
  mkdirSync(directory, { recursive: true });
  const generated = new Set(changes.map(change => change.path));
  for (const change of changes) {
    if (change.content !== null) writeFileSync(join(cwd, change.path), change.content);
  }
  for (const file of readdirSync(directory)) {
    if (/^\d{3,}\.json$/.test(file) && !generated.has(`${indexDirectory}/${file}`)) unlinkSync(join(directory, file));
  }
}

main().catch(error => {
  console.error(error instanceof Error ? error.message : 'Editorial index generation failed.');
  process.exitCode = 1;
});
