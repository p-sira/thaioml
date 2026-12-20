import { gitBlobSha } from './git-blob';
import type { Octokit } from 'octokit';
import { maxImageBytes, mediaIdPattern } from './article-media';
import { verifiedImage } from './image-bytes';
import { upstreamStatus } from './github-query';

type Repository = { owner: string; repo: string };
export type GitChange =
  | { path: string; content: string; bytes?: never }
  | { path: string; bytes: Buffer | null; content?: never }
  | { path: string; existingBlob: () => Promise<string>; content?: never; bytes?: never };
export type CommitIdentity = { name: string; email: string };
export type GitTree = Awaited<ReturnType<Octokit['rest']['git']['createTree']>>['data'];

export class EditorialBranchChangedError extends Error {
  constructor(readonly head: string) {
    super('The editorial branch advanced during the operation.');
  }
}

export class EditorialWriteUnconfirmedError extends Error {
  constructor(cause: unknown) {
    super('Studio could not confirm your save. Your edits are preserved.', { cause });
  }
}

export { gitBlobSha } from './git-blob';
function missing(error: unknown) {
  return typeof error === 'object' && error !== null && 'status' in error && error.status === 404;
}
export async function branchHead(octokit: Octokit, repository: Repository, branch: string) {
  const { data } = await octokit.rest.git.getRef({ ...repository, ref: `heads/${branch}` });
  return data.object.sha;
}

export async function readGitBlob(octokit: Octokit, repository: Repository, sha: string) {
  const { data } = await octokit.rest.git.getBlob({ ...repository, file_sha: sha });
  const bytes = Buffer.from(data.content, 'base64');
  if (data.encoding !== 'base64' || gitBlobSha(bytes) !== sha) throw new Error('GitHub returned invalid blob content.');
  return bytes;
}

/** Read bytes at a pinned commit, using Git blobs for Contents API files over 1 MB. */
export async function readGitImage(octokit: Octokit, repository: Repository, path: string, ref: string, id: string) {
  try {
    const { data } = await octokit.rest.repos.getContent({
      ...repository, path, ref, headers: { accept: 'application/vnd.github.object+json' },
    });
    if (Array.isArray(data) || data.type !== 'file' || data.size > maxImageBytes) throw new Error('Invalid stored image.');
    const bytes = data.encoding === 'base64' ? Buffer.from(data.content, 'base64') : await readGitBlob(octokit, repository, data.sha);
    return verifiedImage(bytes, id);
  } catch (error) {
    if (missing(error)) return null;
    throw error;
  }
}

export async function listGitImages(octokit: Octokit, repository: Repository, directory: string, ref: string) {
  try {
    const { data } = await octokit.rest.repos.getContent({ ...repository, path: directory, ref });
    if (!Array.isArray(data)) throw new Error('Invalid article media directory.');
    return data.filter(entry => entry.type === 'file' && mediaIdPattern.test(entry.name)).map(entry => entry.name);
  } catch (error) {
    if (missing(error)) return [];
    throw error;
  }
}

/** A single fast-forward commit changes all files or none. No force pushes.
 * If another writer advances the branch, updateRef rejects the stale parent.
 */
export async function commitFiles(octokit: Octokit, repository: Repository, branch: string, { head, baseTree }: { head: string; baseTree: string },
  changes: GitChange[], message: string, identity: CommitIdentity,
  augment: (stagedTree: Promise<GitTree>) => Promise<{ path: string; content: string | null }[]>,
  report: (stage: string) => void = () => {},
) {
  const tree: ({ path: string; mode: '100644'; type: 'blob' } & ({ sha: string | null } | { content: string }))[] = [];
  for (const change of changes) {
    const entry = { path: change.path, mode: '100644', type: 'blob' } as const;
    if (change.content !== undefined) {
      tree.push({ ...entry, content: change.content });
      continue;
    }
    let sha: string | null = null;
    if ('existingBlob' in change) {
      sha = await change.existingBlob();
    } else if (change.bytes !== null) {
      const bytes = change.bytes;
      const blob = await octokit.rest.git.createBlob({ ...repository, content: bytes.toString('base64'), encoding: 'base64' });
      sha = blob.data.sha;
      if (sha !== gitBlobSha(bytes)) throw new Error('GitHub returned an unexpected blob identifier.');
    }
    tree.push({ ...entry, sha });
  }
  report('stage the article and prepare the Studio index');
  const stagedTree = octokit.rest.git.createTree({ ...repository, base_tree: baseTree, tree }).then(({ data }) => data);
  const [nextTree, additions] = await Promise.all([stagedTree, augment(stagedTree)]);
  let finalTree = nextTree.sha;
  if (additions.length) {
    report('stage the Studio index');
    const { data } = await octokit.rest.git.createTree({
      ...repository, base_tree: finalTree,
      tree: additions.map(({ path, content }) => ({
        path, mode: '100644', type: 'blob', ...(content === null ? { sha: null } : { content }),
      })),
    });
    finalTree = data.sha;
  }
  report('create the GitHub commit');
  const { data: commit } = await octokit.rest.git.createCommit({ ...repository, message, tree: finalTree, parents: [head], author: identity, committer: identity });
  report('update the editorial branch');
  try {
    await octokit.rest.git.updateRef({ ...repository, ref: `heads/${branch}`, sha: commit.sha, force: false });
  } catch (error) {
    const status = upstreamStatus(error);
    // GitHub also uses 422 for validation and spam protection.
    const rejected = status === 409 || (status === 422 && error instanceof Error
      && /^update is not a fast[- ]forward\b/i.test(error.message));
    if (!rejected && status !== undefined && status < 500) throw error;
    const latest = await branchHead(octokit, repository, branch).catch(() => null);
    if (latest === commit.sha) return commit.sha;
    if (rejected && latest && latest !== head) throw new EditorialBranchChangedError(latest);
    if (rejected) throw error;
    // The ref update may have succeeded before the connection failed, and
    // another writer may already have advanced the branch again.
    if (latest && latest !== head) {
      const comparison = await octokit.rest.repos.compareCommitsWithBasehead({
        ...repository, basehead: `${commit.sha}...${latest}`, per_page: 1,
      }).catch(() => null);
      if (comparison?.data.status === 'ahead' || comparison?.data.status === 'identical') {
        console.info('Studio write confirmed in branch history');
        return commit.sha;
      }
    }
    // An ambiguous write must never be replayed automatically.
    throw new EditorialWriteUnconfirmedError(error);
  }
  return commit.sha;
}
