import 'server-only';
import { Octokit } from 'octokit';
import { branchHead, readGitBlob } from './github-media';
import { editorialBranch, getEditorialRepository, githubToken, type Repository } from './github-config';
import { upstreamStatus } from './github-query';

export const getOctokit = () => new Octokit({
  auth: githubToken(),
  // Writes are already sequential. Avoid Octokit's cross-request timer queue
  // in Workers and surface rate limits and ambiguous branch writes directly.
  retry: { enabled: false },
  throttle: { enabled: false },
});

export async function getEditorialStore(octokit: Octokit, repository = getEditorialRepository()) {
  const [{ data }, sha] = await Promise.all([
    octokit.rest.repos.get(repository),
    branchHead(octokit, repository, editorialBranch),
  ]);
  if (!data.private || data.visibility !== 'private') throw new Error('The editorial repository must be private.');
  return { repository, sha };
}

export async function readFile(octokit: Octokit, repository: Repository, path: string, ref: string) {
  const file = await octokit.rest.repos.getContent({
    ...repository, path, ref, headers: { accept: 'application/vnd.github.object+json' },
  }).catch(error => {
    if (upstreamStatus(error) === 404) return null;
    throw error;
  });
  if (!file) return null;
  const { data } = file;
  if (Array.isArray(data) || data.type !== 'file') throw new Error('The repository path does not point to a file.');
  const bytes = data.encoding === 'none' ? await readGitBlob(octokit, repository, data.sha) : Buffer.from(data.content, 'base64');
  return { content: bytes.toString('utf8'), sha: data.sha };
}
