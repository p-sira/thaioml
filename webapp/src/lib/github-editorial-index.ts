import type { Octokit } from 'octokit';
import { buildEditorialIndex, type DraftTree } from './editorial-index-build';
import { draftFilename, editorialDirectory, gitOid, indexDirectory, isEditorialDraftPath, manifestPath, parseManifest, shardPath } from './editorial-index';
import { editorialBranch, githubToken, type Repository } from './github-config';
import { blobText, githubQuery, type GitHubTextBlob } from './github-query';
import { commitFiles, readGitBlob, type CommitIdentity, type GitChange, type GitTree } from './github-media';

async function readTree(client: Octokit, repository: Repository, oid: string) {
  const { data } = await client.rest.git.getTree({ ...repository, tree_sha: oid });
  if (data.truncated) throw new Error('GitHub returned an incomplete editorial tree.');
  return data.tree;
}

async function draftTree(client: Octokit, repository: Repository, root: string | GitTree): Promise<DraftTree> {
  const entries = typeof root === 'string' || root.truncated
    ? await readTree(client, repository, typeof root === 'string' ? root : root.sha)
    : root.tree;
  const oid = entries.find(entry => entry.path === editorialDirectory && entry.type === 'tree')?.sha;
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
  return commitFiles(client, repository, editorialBranch, head, changes, message, identity, async (oldRoot, stagedTree) => {
    const changed = new Map<string, string>();
    for (const change of changes) {
      if (change.content !== undefined && isEditorialDraftPath(change.path)) {
        changed.set(change.path.slice(editorialDirectory.length + 1), change.content);
      }
    }
    const priorIndex = async () => {
      const file = await indexContent(client, repository, manifestPath, head);
      const manifest = parseManifest(file && !Array.isArray(file) && file.type === 'file' && file.encoding === 'base64'
        ? Buffer.from(file.content, 'base64').toString('utf8') : null);
      if (!manifest) return undefined;
      return {
        manifest,
        tree: await draftTree(client, repository, oldRoot),
        readShards: (pages: number[]) => readShards(repository, head, pages),
      };
    };
    const [tree, previous] = await Promise.all([
      stagedTree.then(root => draftTree(client, repository, root)),
      priorIndex(),
    ]);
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
