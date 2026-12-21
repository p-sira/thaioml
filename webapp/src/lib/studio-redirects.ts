import 'server-only';
import { currentUser } from '@clerk/nextjs/server';
import { ArticleInputError } from './article-input-error';
import { canManageLibraryRedirects, editorialActor } from './editorial-access';
import { gitOid } from './editorial-index';
import { editorialBranch } from './github-config';
import { commitFiles, gitBlobSha } from './github-media';
import { defaultLibraryRedirects, libraryRedirectsPath, parseLibraryRedirects } from './library-redirects';
import { getEditorialStore, getOctokit, readFile } from './studio-git-store';
import { commitIdentity, retryEditorialWrite } from './studio-github';

async function redirectEditor() {
  const user = await currentUser();
  if (!user) throw new ArticleInputError('Sign in to manage library redirects.', 401);
  const actor = editorialActor(user.id, user.publicMetadata);
  if (!canManageLibraryRedirects(actor.roles)) throw new ArticleInputError('Your account cannot manage library redirects.', 403);
  return { user, actor };
}

export async function loadStudioRedirects() {
  await redirectEditor();
  const octokit = getOctokit();
  const { repository, sha } = await getEditorialStore(octokit);
  const file = await readFile(octokit, repository, libraryRedirectsPath, sha);
  return {
    redirects: file ? parseLibraryRedirects(JSON.parse(file.content)) : defaultLibraryRedirects,
    revision: file?.sha ?? null,
  };
}

export async function saveStudioRedirects(input: unknown, revision: unknown) {
  return retryEditorialWrite('save library redirects', async ({ user, octokit, repository, head }) => {
    if (revision !== null && (typeof revision !== 'string' || !gitOid.test(revision))) {
      throw new ArticleInputError('Reload the redirect editor and try again.');
    }
    const redirects = parseLibraryRedirects(input);
    const content = JSON.stringify(redirects, null, 2) + '\n';
    const saved = await readFile(octokit, repository, libraryRedirectsPath, head);
    if (saved?.content === content) return { redirects, revision: saved.sha };
    if ((saved?.sha ?? null) !== revision) {
      throw new ArticleInputError('Someone updated the redirects while you were editing. Reload to see the latest rules.', 409);
    }
    const { data: commit } = await octokit.rest.git.getCommit({ ...repository, commit_sha: head });
    await commitFiles(octokit, repository, editorialBranch, { head, baseTree: commit.tree.sha },
      [{ path: libraryRedirectsPath, content }], 'Update library redirects via ThaiOML Studio',
      commitIdentity(user), async () => []);
    return { redirects, revision: gitBlobSha(Buffer.from(content)) };
  }, undefined, undefined, redirectEditor);
}
