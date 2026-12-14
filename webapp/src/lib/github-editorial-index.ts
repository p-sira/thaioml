import type { Octokit } from 'octokit';
import { buildEditorialIndex, type DraftTree } from './editorial-index-build';
import { draftFilename, editorialDirectory, gitOid, indexDirectory, isEditorialDraftPath, manifestPath, parseManifest, shardPath } from './editorial-index';
import { editorialBranch, githubToken, type Repository } from './github-config';
import { blobText, githubQuery, type GitHubTextBlob } from './github-query';
import { commitFiles, gitBlobSha, readGitBlob, type CommitIdentity, type GitChange, type GitTree } from './github-media';

async function readTree(client: Octokit, repository: Repository, oid: string) {
  const { data } = await client.rest.git.getTree({ ...repository, tree_sha: oid });
  if (data.truncated) throw new Error('GitHub returned an incomplete editorial tree.');
  return data.tree;
}

async function draftDirectoryOid(client: Octokit, repository: Repository, root: string | GitTree) {
  const entries = typeof root === 'string' || root.truncated
    ? await readTree(client, repository, typeof root === 'string' ? root : root.sha)
    : root.tree;
  return entries.find(entry => entry.path === editorialDirectory && entry.type === 'tree')?.sha ?? null;
}

async function draftTree(client: Octokit, repository: Repository, oid: string | null): Promise<DraftTree> {
  if (!oid) return { oid: null, files: [] };
  const files = (await readTree(client, repository, oid)).flatMap(({ path, sha, mode, type }) =>
    type === 'blob' && mode === '100644' && path && draftFilename.test(path) && sha && gitOid.test(sha) ? [{ name: path, oid: sha }] : []);
  return { oid, files };
}

async function indexContent(client: Octokit, repository: Repository, path: string, ref: string) {
  try {
    const { data } = await client.rest.repos.getContent({ ...repository, path, ref });
    return data;
  } catch (error) {
    if (typeof error === 'object' && error && 'status' in error && error.status === 404) return null;
    throw error;
  }
}

async function readDrafts(client: Octokit, repository: Repository, files: DraftTree['files'], changed: Map<string, string>) {
  const texts = new Map(changed);
  const missing = files.filter(file => !texts.has(file.name));
  for (let i = 0; i < missing.length; i += 50) {
    const batch = missing.slice(i, i + 50);
    const fields = batch.map(({ oid }, index) => `a${index}:object(oid:"${oid}"){... on Blob{text isTruncated}}`).join('\n');
    const blobs = await githubQuery<Record<string, GitHubTextBlob | null>>(
      `query($owner:String!,$repo:String!){repository(owner:$owner,name:$repo){${fields}}}`, repository, githubToken(),
    );
    for (const [index, file] of batch.entries()) {
      const text = blobText(blobs[`a${index}`]);
      texts.set(file.name, text ?? (await readGitBlob(client, repository, file.oid)).toString('utf8'));
    }
  }
  return files.map(file => {
    const text = texts.get(file.name);
    if (text === undefined) throw new Error('Missing editorial draft content.');
    return text;
  });
}

async function readShards(repository: Repository, head: string, pages: number[]) {
  if (!gitOid.test(head)) throw new Error('Invalid editorial commit SHA.');
  const result = new Map<number, string>();
  for (let i = 0; i < pages.length; i += 25) {
    const batch = pages.slice(i, i + 25);
    const fields = batch.map(page => `p${page}:object(expression:"${head}:${shardPath(page)}"){... on Blob{text isTruncated}}`).join('\n');
    const blobs = await githubQuery<Record<string, GitHubTextBlob | null>>(
      `query($owner:String!,$repo:String!){repository(owner:$owner,name:$repo){${fields}}}`, repository, githubToken(),
    );
    for (const page of batch) {
      const text = blobText(blobs[`p${page}`]);
      if (text !== null) result.set(page, text);
    }
  }
  return result;
}

export async function commitEditorialFiles(
  client: Octokit, repository: Repository, head: string, changes: GitChange[], message: string, identity: CommitIdentity,
  report?: (stage: string) => void,
) {
  report?.('stage the article changes');
  const [{ data: parent }, file] = await Promise.all([
    client.rest.git.getCommit({ ...repository, commit_sha: head }),
    indexContent(client, repository, manifestPath, head),
  ]);
  const manifest = parseManifest(file && !Array.isArray(file) && file.type === 'file' && file.encoding === 'base64'
    ? Buffer.from(file.content, 'base64').toString('utf8') : null);
  const baseTree = parent.tree.sha;
  return commitFiles(client, repository, editorialBranch, { head, baseTree }, changes, message, identity, async stagedTree => {
    const changed = new Map<string, string>();
    for (const change of changes) {
      if (change.content !== undefined && isEditorialDraftPath(change.path)) {
        changed.set(change.path.slice(editorialDirectory.length + 1), change.content);
      }
    }
    const priorIndex = async () => {
      if (!manifest) return undefined;
      const oid = await draftDirectoryOid(client, repository, baseTree);
      return {
        manifest,
        // Keep stale shard counts for cleanup, but never reuse stale summaries.
        tree: oid === manifest.tree ? await draftTree(client, repository, oid) : { oid, files: [] },
        readShards: (pages: number[]) => readShards(repository, head, pages),
      };
    };
    const [oid, previous] = await Promise.all([
      stagedTree.then(root => draftDirectoryOid(client, repository, root)),
      priorIndex(),
    ]);
    // Replacing one regular draft preserves Git's directory ordering. Reuse
    // the pinned listing and take the new directory SHA from GitHub.
    let tree: DraftTree | undefined;
    if (previous && oid && changes.length === 1 && changed.size === 1) {
      const [[name, content]] = changed;
      const index = previous.tree.files.findIndex(file => file.name === name);
      if (index >= 0) {
        const files = previous.tree.files.slice();
        files[index] = { name, oid: gitBlobSha(Buffer.from(content)) };
        tree = { oid, files };
      }
    }
    tree ??= await draftTree(client, repository, oid);
    // Keep a request-sized update synchronous. The private repository's
    // push workflow rebuilds the index when a larger update is needed.
    const indexChanges = await buildEditorialIndex(tree, files => readDrafts(client, repository, files, changed), previous, {
      pages: 4, drafts: 10,
    });
    if (!indexChanges.some(change => change.content === null)) return indexChanges;
    const existing = await indexContent(client, repository, indexDirectory, head);
    const paths = new Set(Array.isArray(existing) ? existing.map(file => file.path) : []);
    return indexChanges.filter(change => change.content !== null || paths.has(change.path));
  }, report);
}
