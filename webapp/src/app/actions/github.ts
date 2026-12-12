'use server';

import { Octokit } from 'octokit';
import { clerkClient, currentUser } from '@clerk/nextjs/server';
import matter from 'gray-matter';
import { validateCitationDocument } from '@/lib/citations';
import type { EditorialArticle, ArticleData } from '@/lib/editorial';
import { applyEditorialCollections, editorialCollectionMembership, type EditorialCollectionMembership } from '@/lib/editorial-collections';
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

const publicRepository = { owner: 'p-sira', repo: 'thaioml' };
const editorialBranch = 'editorial';
type Repository = typeof publicRepository;

async function getEditorialStore(octokit: Octokit) {
  const configured = process.env.THAIOML_EDITORIAL_REPOSITORY?.trim();
  const match = configured?.match(/^([A-Za-z0-9-]+)\/([A-Za-z0-9_.-]+)$/);
  if (!configured || !match || configured.toLowerCase() === `${publicRepository.owner}/${publicRepository.repo}`.toLowerCase()) {
    throw new Error('Configure a separate private editorial repository.');
  }
  const repository = { owner: match[1], repo: match[2] };
  const { data } = await octokit.rest.repos.get(repository);
  if (!data.private || data.visibility !== 'private') throw new Error('The editorial repository must be private.');
  const { data: ref } = await octokit.rest.git.getRef({ ...repository, ref: `heads/${editorialBranch}` });
  return { repository, sha: ref.object.sha };
}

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

async function readFile(octokit: Octokit, repository: Repository, path: string, ref: string) {
  try {
    const { data } = await octokit.rest.repos.getContent({ ...repository, path, ref });
    if (Array.isArray(data) || data.type !== 'file') throw new Error('Path is not a file.');
    return { content: Buffer.from(data.content, 'base64').toString('utf-8'), sha: data.sha };
  } catch (error) {
    if (notFound(error)) return null;
    throw error;
  }
}

async function readEditorialSource(octokit: Octokit, repository: Repository, filePath: string) {
  const draft = await readFile(octokit, repository, filePath, editorialBranch);
  if (draft) return { ...draft, draftSha: draft.sha };
  const publishedPath = filePath.replace('/editorial/', '/articles/');
  const published = await readFile(octokit, publicRepository, publishedPath, 'main');
  if (published) return { ...published, content: draftFromPublished(published.content), draftSha: undefined };
  return { content: null, sha: null, draftSha: undefined };
}

export async function saveMarkdownFile(filePath: string, content: string, message: string, expectedSha?: string | null, reviewRequest?: ReviewRequest) {
  validateCitationDocument(content);
  assertArticlePath(filePath);
  const { user, actor } = await editorialUser();

  const octokit = getOctokit();
  const { repository } = await getEditorialStore(octokit);
  // Reject unauthorized or stale changes before any branch mutations.
  const initial = await readEditorialSource(octokit, repository, filePath);
  assertExpectedRevision(initial.sha, expectedSha);
  if (initial.content && (!canAccessEditorialDocument(initial.content, actor)
    || (!initial.draftSha && !actor.roles.some(role => role === 'admin' || role === 'editor')))) {
    throw new Error('You are not assigned to this article.');
  }
  if (reviewRequest && !initial.draftSha) throw new Error('Save the editorial draft before recording a review.');
  content = await prepareEditorialDocument({ previous: initial.content, proposed: content, actor, request: reviewRequest, reviewerRoles });

  // Recheck after validation and reviewer lookup. The two repositories are
  // independent; never merge the private editorial history into public main.
  const source = await readEditorialSource(octokit, repository, filePath);
  assertExpectedRevision(source.sha, expectedSha);
  if (source.draftSha !== initial.draftSha) throw new Error('The article has changed. Reload it before saving.');

  // Commit only to the private editorial repository.
  const base64Content = Buffer.from(content).toString('base64');

  const { data: saved } = await octokit.rest.repos.createOrUpdateFileContents({
    ...repository,
    path: filePath,
    message: message || `Update ${filePath}`,
    content: base64Content,
    sha: source.draftSha,
    branch: editorialBranch,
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
  const { repository } = await getEditorialStore(octokit);
  const { content, sha, draftSha } = await readEditorialSource(octokit, repository, filePath);
  if (content !== null && (!canAccessEditorialDocument(content, actor)
    || (!draftSha && !actor.roles.some(role => role === 'admin' || role === 'editor')))) {
    return { content: null, sha: null, isStaged: false, forbidden: true };
  }
  return { content, sha, isStaged: Boolean(draftSha), forbidden: false };
}

const editorialDirectory = 'webapp/content/docs/editorial';
const dashboardFields = [
  'title', 'review_status', 'abstract', 'active_author', 'assigned_editor',
  'assigned_student_reviewers', 'assigned_reviewers', 'authors', 'editors',
  'student_reviewers', 'reviewers', 'snomed_id', 'id', 'type', 'specialty', 'tags',
  'parents', 'editorial_division', 'editorial_section',
] as const satisfies readonly (keyof ArticleData)[];

export async function listEditorialArticles(): Promise<EditorialArticle[]> {
  const { actor } = await editorialUser();
  const octokit = getOctokit();
  const { repository, sha } = await getEditorialStore(octokit);
  let treeSha = sha;

  // Walk the pinned tree rather than using the Contents API's 1,000-file
  // directory listing. No unrelated repository blobs need to be loaded.
  const getTree = async (sha: string) => {
    const { data } = await octokit.rest.git.getTree({ ...repository, tree_sha: sha });
    if (data.truncated) throw new Error('GitHub returned an incomplete editorial tree.');
    return data.tree;
  };
  for (const part of editorialDirectory.split('/')) {
    const entry = (await getTree(treeSha)).find(entry => entry.path === part && entry.type === 'tree');
    if (!entry?.sha) return [];
    treeSha = entry.sha;
  }
  const files = (await getTree(treeSha)).flatMap(entry =>
    entry.type === 'blob' && entry.mode === '100644' && entry.path && /^[A-Za-z0-9][A-Za-z0-9_-]*\.md$/.test(entry.path)
      && entry.sha && /^[0-9a-f]{40}$/.test(entry.sha)
      ? [{ path: `${editorialDirectory}/${entry.path}`, sha: entry.sha }] : []);
  const batches = Array.from({ length: Math.ceil(files.length / 50) }, (_, i) => files.slice(i * 50, (i + 1) * 50));
  const articles: EditorialArticle[] = [];
  const collections: EditorialCollectionMembership[] = [];
  type BlobResult = { text: string | null; isTruncated: boolean };
  for (let i = 0; i < batches.length; i += 4) {
    const results = await Promise.all(batches.slice(i, i + 4).map(async batch => {
      // Blob IDs are validated Git object hashes, not user input. Read immutable
      // objects in bounded batches to avoid thousands of Contents API requests.
      const fields = batch.map((file, j) => `a${j}:object(oid:"${file.sha}"){... on Blob{text isTruncated}}`).join('\n');
      const { repository: blobs } = await octokit.graphql<{ repository: Record<string, BlobResult | null> }>(
        `query($owner:String!,$repo:String!){repository(owner:$owner,name:$repo){${fields}}}`,
        repository,
      );
      return batch.flatMap((file, j) => {
        const blob = blobs?.[`a${j}`];
        if (!blob || blob.isTruncated || typeof blob.text !== 'string') {
          throw new Error(`GitHub returned incomplete article content: ${file.path}`);
        }
        if (!canAccessEditorialDocument(blob.text, actor)) return [];
        const { data, content } = matter(blob.text);
        const article = { path: file.path, data: Object.fromEntries(dashboardFields.map(key => [key, data[key]])) as ArticleData };
        const collection = editorialCollectionMembership(article, content);
        if (collection) collections.push(collection);
        return [article];
      });
    }));
    articles.push(...results.flat());
  }
  return applyEditorialCollections(articles, collections).sort((a, b) => (a.data.title || a.path).localeCompare(b.data.title || b.path));
}

export async function moveMarkdownFile(oldPath: string, newPath: string, content: string, message: string, expectedSha?: string | null) {
  validateCitationDocument(content);
  assertArticlePath(oldPath);
  assertArticlePath(newPath, 'articles');
  if (oldPath.replace('/editorial/', '/articles/') !== newPath) throw new Error('Invalid publication destination.');
  const { user, actor } = await editorialUser();
  if (!actor.roles.some(role => role === 'admin' || role === 'editor')) throw new Error('Only editors may publish articles.');
  const octokit = getOctokit();
  const { repository } = await getEditorialStore(octokit);
  const draft = await readFile(octokit, repository, oldPath, editorialBranch);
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
    await octokit.rest.repos.getBranch({ ...publicRepository, branch: publishBranch });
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
      ...publicRepository,
      ref: 'heads/main'
    });

    await octokit.rest.git.createRef({
      ...publicRepository,
      ref: publishRef,
      sha: mainRef.object.sha
    });
  }

  // 4. Get SHA if file already exists on publish branch
  let sha: string | undefined = undefined;
  try {
    const { data } = await octokit.rest.repos.getContent({
      ...publicRepository,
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
    ...publicRepository,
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
    ...publicRepository,
    state: 'open',
    head: `${publicRepository.owner}:${publishBranch}`,
    base: 'main'
  });

  if (pulls.length === 0) {
    const { data: pr } = await octokit.rest.pulls.create({
      ...publicRepository,
      title: `Publish: ${filename}`,
      head: publishBranch,
      base: 'main',
      body: `Automated PR for publishing article \`${filename}\` from ThaiOML Studio.`
    });

    await octokit.rest.pulls.requestReviewers({
      ...publicRepository,
      pull_number: pr.number,
      reviewers: ['p-sira']
    });
  }

  // 7. Delete only the approved draft that was actually validated. If it
  // changed during publication, GitHub rejects the stale SHA and retains it.
  await octokit.rest.repos.deleteFile({
    ...repository,
    path: oldPath,
    message: `Delete ${oldPath} (publication PR for ${newPath})`,
    sha: draft.sha,
    branch: editorialBranch,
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
