'use server';

import { Octokit } from 'octokit';
import { clerkClient, currentUser } from '@clerk/nextjs/server';
import { validateCitationDocument } from '@/lib/citations';
import {
  assertArticlePath, assertExpectedRevision, canAccessEditorialDocument, draftFromPublished, isEditorialRole,
  prepareEditorialDocument, rolesFromMetadata, type ReviewRequest,
} from '@/lib/editorial-review';

const getOctokit = () => {
  const token = process.env.THAIOML_BOT_GITHUB_TOKEN || process.env.THAIOML_BOT;
  if (!token) {
    throw new Error('Neither THAIOML_BOT_GITHUB_TOKEN nor THAIOML_BOT token is set');
  }
  return new Octokit({ auth: token });
};

const OWNER = 'p-sira';
const REPO = 'thaioml';

async function editorialUser() {
  const user = await currentUser();
  if (!user) throw new Error('Unauthorized');
  const roles = rolesFromMetadata(user.publicMetadata);
  if (!user.username || !roles.some(isEditorialRole)) throw new Error('Forbidden');
  return { user, actor: { username: user.username, roles } };
}

async function reviewerRoles(username: string) {
  const client = await clerkClient();
  const { data } = await client.users.getUserList({ username: [username], limit: 1 });
  return rolesFromMetadata(data.find(user => user.username?.toLowerCase() === username.toLowerCase())?.publicMetadata);
}

function notFound(error: unknown) {
  return typeof error === 'object' && error !== null && 'status' in error && error.status === 404;
}

async function readFile(octokit: Octokit, path: string, ref: string) {
  try {
    const { data } = await octokit.rest.repos.getContent({ owner: OWNER, repo: REPO, path, ref });
    if (Array.isArray(data) || data.type !== 'file') throw new Error('Path is not a file.');
    return { content: Buffer.from(data.content, 'base64').toString('utf-8'), sha: data.sha };
  } catch (error) {
    if (notFound(error)) return null;
    throw error;
  }
}

async function readEditorialSource(octokit: Octokit, filePath: string) {
  const draft = await readFile(octokit, filePath, 'editorial');
  if (draft) return { ...draft, draftSha: draft.sha };
  const publishedPath = filePath.replace('/editorial/', '/articles/');
  const published = await readFile(octokit, publishedPath, 'main');
  if (published) return { ...published, content: draftFromPublished(published.content), draftSha: undefined };
  return { content: null, sha: null, draftSha: undefined };
}

export async function saveMarkdownFile(filePath: string, content: string, message: string, expectedSha?: string | null, reviewRequest?: ReviewRequest) {
  validateCitationDocument(content);
  assertArticlePath(filePath);
  const { user, actor } = await editorialUser();

  const octokit = getOctokit();
  // Reject unauthorized or stale changes before any branch mutations.
  const initial = await readEditorialSource(octokit, filePath);
  assertExpectedRevision(initial.sha, expectedSha);
  if (initial.content && (!canAccessEditorialDocument(initial.content, actor)
    || (!initial.draftSha && !actor.roles.some(role => role === 'admin' || role === 'editor')))) {
    throw new Error('You are not assigned to this article.');
  }
  if (reviewRequest && !initial.draftSha) throw new Error('Save the editorial draft before recording a review.');
  content = await prepareEditorialDocument({ previous: initial.content, proposed: content, actor, request: reviewRequest, reviewerRoles });

  // 1. Check if 'editorial' branch exists
  let editorialBranchExists = false;
  try {
    await octokit.rest.repos.getBranch({ owner: OWNER, repo: REPO, branch: 'editorial' });
    editorialBranchExists = true;
  } catch (error: unknown) {
    if (typeof error === 'object' && error !== null && 'status' in error && (error as { status: number }).status === 404) {
      editorialBranchExists = false;
    } else {
      throw error;
    }
  }

  // 2. If it doesn't exist, create it from main
  if (!editorialBranchExists) {
    const { data: mainRef } = await octokit.rest.git.getRef({
      owner: OWNER,
      repo: REPO,
      ref: 'heads/main'
    });

    await octokit.rest.git.createRef({
      owner: OWNER,
      repo: REPO,
      ref: 'refs/heads/editorial',
      sha: mainRef.object.sha
    });
  } else {
    // 3. If it does exist, attempt to merge main into editorial
    try {
      await octokit.rest.repos.merge({
        owner: OWNER,
        repo: REPO,
        base: 'editorial',
        head: 'main',
        commit_message: 'Merge main into editorial'
      });
    } catch (error: unknown) {
      // 409 means merge conflict. 
      if (typeof error === 'object' && error !== null && 'status' in error && (error as { status: number }).status === 409) {
        throw new Error('Merge conflict when updating editorial branch from main. Please resolve manually on GitHub.');
      }
      // Any other error we might just log or throw
      console.warn('Merge main into editorial failed (it might be already up to date):', error);
    }
  }

  // 4. Recheck after synchronizing main. GitHub's file SHA also protects the
  // actual write from concurrent changes between this read and the write.
  const source = await readEditorialSource(octokit, filePath);
  assertExpectedRevision(source.sha, expectedSha);
  if (source.draftSha !== initial.draftSha) throw new Error('The article has changed. Reload it before saving.');

  // 5. Commit the file to the editorial branch
  const base64Content = Buffer.from(content).toString('base64');

  const { data: saved } = await octokit.rest.repos.createOrUpdateFileContents({
    owner: OWNER,
    repo: REPO,
    path: filePath,
    message: message || `Update ${filePath}`,
    content: base64Content,
    sha: source.draftSha,
    branch: 'editorial',
    committer: {
      name: user.firstName ? `${user.firstName} ${user.lastName || ''}`.trim() : 'ThaiOML Studio',
      email: user.emailAddresses[0]?.emailAddress || 'studio@thaioml.org',
    },
    author: {
      name: user.firstName ? `${user.firstName} ${user.lastName || ''}`.trim() : 'ThaiOML Studio',
      email: user.emailAddresses[0]?.emailAddress || 'studio@thaioml.org',
    },
  });
  return { success: true, content, sha: saved.content?.sha };
}

export async function getMarkdownFile(filePath: string) {
  const { actor } = await editorialUser();
  assertArticlePath(filePath);
  const octokit = getOctokit();
  const { content, sha, draftSha } = await readEditorialSource(octokit, filePath);
  if (content !== null && (!canAccessEditorialDocument(content, actor)
    || (!draftSha && !actor.roles.some(role => role === 'admin' || role === 'editor')))) {
    return { content: null, sha: null, isStaged: false, forbidden: true };
  }
  return { content, sha, isStaged: Boolean(draftSha), forbidden: false };
}

export async function listMarkdownFiles(directoryPath: string) {
  await editorialUser();
  if (directoryPath !== 'webapp/content/docs/editorial') throw new Error('Invalid editorial directory.');

  const octokit = getOctokit();

  // Try fetching from editorial branch first
  try {
    const { data } = await octokit.rest.repos.getContent({
      owner: OWNER,
      repo: REPO,
      path: directoryPath,
      ref: 'editorial'
    });

    if (Array.isArray(data)) {
      return { files: data.filter(f => f.type === 'file' && f.name.endsWith('.md')) };
    }
  } catch (error: unknown) {
    if (typeof error === 'object' && error !== null && 'status' in error && (error as { status: number }).status !== 404) {
      throw error;
    }
  }

  // Fallback to fetching from main
  try {
    const { data } = await octokit.rest.repos.getContent({
      owner: OWNER,
      repo: REPO,
      path: directoryPath,
    });

    if (Array.isArray(data)) {
      return { files: data.filter(f => f.type === 'file' && f.name.endsWith('.md')) };
    }
    return { files: [] };
  } catch (error: unknown) {
    if (typeof error === 'object' && error !== null && 'status' in error && (error as { status: number }).status === 404) {
      return { files: [] };
    }
    throw error;
  }
}

export async function moveMarkdownFile(oldPath: string, newPath: string, content: string, message: string, expectedSha?: string | null) {
  validateCitationDocument(content);
  assertArticlePath(oldPath);
  assertArticlePath(newPath, 'articles');
  if (oldPath.replace('/editorial/', '/articles/') !== newPath) throw new Error('Invalid publication destination.');
  const { user, actor } = await editorialUser();
  if (!actor.roles.some(role => role === 'admin' || role === 'editor')) throw new Error('Only editors may publish articles.');
  const octokit = getOctokit();
  const draft = await readFile(octokit, oldPath, 'editorial');
  if (!draft) throw new Error('Save the editorial draft before publishing.');
  assertExpectedRevision(draft.sha, expectedSha);
  content = await prepareEditorialDocument({ previous: draft.content, proposed: content, actor, publishing: true, reviewerRoles });

  // 1. Determine the publish branch name based on the file name
  const filename = newPath.split('/').pop()?.replace('.md', '') || 'article';
  const publishBranch = `publish/${filename}`;
  const publishRef = `refs/heads/${publishBranch}`;

  // 2. Check if publish branch exists
  let publishBranchExists = false;
  try {
    await octokit.rest.repos.getBranch({ owner: OWNER, repo: REPO, branch: publishBranch });
    publishBranchExists = true;
  } catch (error: unknown) {
    if (typeof error === 'object' && error !== null && 'status' in error && (error as { status: number }).status === 404) {
      publishBranchExists = false;
    } else {
      throw error;
    }
  }

  // 3. If it doesn't exist, create it from main
  if (!publishBranchExists) {
    const { data: mainRef } = await octokit.rest.git.getRef({
      owner: OWNER,
      repo: REPO,
      ref: 'heads/main'
    });

    await octokit.rest.git.createRef({
      owner: OWNER,
      repo: REPO,
      ref: publishRef,
      sha: mainRef.object.sha
    });
  }

  // 4. Get SHA if file already exists on publish branch
  let sha: string | undefined = undefined;
  try {
    const { data } = await octokit.rest.repos.getContent({
      owner: OWNER,
      repo: REPO,
      path: newPath,
      ref: publishBranch,
    });
    if (!Array.isArray(data) && data.type === 'file') {
      sha = data.sha;
    }
  } catch (error: unknown) {
    if (typeof error === 'object' && error !== null && 'status' in error && (error as { status: number }).status !== 404) {
      throw error;
    }
  }

  // 5. Commit the new file to the publish branch
  const base64Content = Buffer.from(content).toString('base64');
  await octokit.rest.repos.createOrUpdateFileContents({
    owner: OWNER,
    repo: REPO,
    path: newPath,
    message: message || `Publish ${newPath}`,
    content: base64Content,
    sha,
    branch: publishBranch,
    committer: {
      name: user.firstName ? `${user.firstName} ${user.lastName || ''}`.trim() : 'ThaiOML Studio',
      email: user.emailAddresses[0]?.emailAddress || 'studio@thaioml.org',
    },
    author: {
      name: user.firstName ? `${user.firstName} ${user.lastName || ''}`.trim() : 'ThaiOML Studio',
      email: user.emailAddresses[0]?.emailAddress || 'studio@thaioml.org',
    },
  });

  // 6. Ensure an open publication PR exists before removing the draft.
  const { data: pulls } = await octokit.rest.pulls.list({
    owner: OWNER,
    repo: REPO,
    state: 'open',
    head: `${OWNER}:${publishBranch}`,
    base: 'main'
  });

  if (pulls.length === 0) {
    const { data: pr } = await octokit.rest.pulls.create({
      owner: OWNER,
      repo: REPO,
      title: `Publish: ${filename}`,
      head: publishBranch,
      base: 'main',
      body: `Automated PR for publishing article \`${filename}\` from ThaiOML Studio.`
    });

    await octokit.rest.pulls.requestReviewers({
      owner: OWNER,
      repo: REPO,
      pull_number: pr.number,
      reviewers: ['p-sira']
    });
  }

  // 7. Delete only the approved draft that was actually validated. If it
  // changed during publication, GitHub rejects the stale SHA and retains it.
  await octokit.rest.repos.deleteFile({
    owner: OWNER,
    repo: REPO,
    path: oldPath,
    message: `Delete ${oldPath} (publication PR for ${newPath})`,
    sha: draft.sha,
    branch: 'editorial',
    committer: {
      name: user.firstName ? `${user.firstName} ${user.lastName || ''}`.trim() : 'ThaiOML Studio',
      email: user.emailAddresses[0]?.emailAddress || 'studio@thaioml.org',
    },
    author: {
      name: user.firstName ? `${user.firstName} ${user.lastName || ''}`.trim() : 'ThaiOML Studio',
      email: user.emailAddresses[0]?.emailAddress || 'studio@thaioml.org',
    },
  });

  return { success: true, content, sha: undefined };
}
