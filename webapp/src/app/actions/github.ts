'use server';

import { Octokit } from 'octokit';
import { clerkClient, currentUser } from '@clerk/nextjs/server';
import matter from 'gray-matter';
import { validateCitationDocument } from '@/lib/citations';
import { articleSlug, removeUnusedMedia, mediaInventory, mediaPath, privateMediaFile, publicMediaFile, publicationMedia, validateArticleMedia, type MediaInventory } from '@/lib/article-media';
import { attachmentImage } from '@/lib/image-bytes';
import { branchHead, commitFiles, gitBlobSha, listGitImages, readGitImage } from '@/lib/github-media';
import { EDITORIAL_BATCH_SIZE, type ArticleData, type EditorialBatch } from '@/lib/editorial';
import { editorialCollectionMembership } from '@/lib/editorial-collections';
import {
  assertArticlePath, assertExpectedRevision, canAccessEditorialDocument, canAccessEditorialMetadata, draftFromPublished, isEditorialRole,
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

function withMediaInventory(content: string, inventory: MediaInventory) {
  const parsed = matter(content, {});
  if (Object.keys(inventory).length) parsed.data.media_inventory = inventory;
  else delete parsed.data.media_inventory;
  return matter.stringify(parsed.content, parsed.data);
}

function trustedMediaDocument(previous: string | null, proposed: string, filePath: string) {
  const inventory = mediaInventory(previous ? matter(previous, {}).data.media_inventory : undefined);
  const parsed = matter(proposed, {});
  validateArticleMedia(parsed.content, articleSlug(filePath), inventory);
  return withMediaInventory(proposed, inventory);
}

function commitIdentity(user: NonNullable<Awaited<ReturnType<typeof currentUser>>>) {
  return {
    name: user.firstName ? `${user.firstName} ${user.lastName || ''}`.trim() : 'ThaiOML Studio',
    email: user.emailAddresses[0]?.emailAddress || 'studio@thaioml.org',
  };
}

async function editableMediaDraft(filePath: string, expectedSha: string) {
  assertArticlePath(filePath);
  const { actor, user } = await editorialUser();
  const octokit = getOctokit();
  const { repository, sha: head } = await getEditorialStore(octokit);
  const draft = await readFile(octokit, repository, filePath, head);
  if (!draft) throw new Error('Save the editorial draft before managing images.');
  assertExpectedRevision(draft.sha, expectedSha);
  const { data, content: body } = matter(draft.content, {});
  const editor = actor.roles.some(role => role === 'admin' || role === 'editor');
  const author = actor.roles.includes('author') && typeof data.active_author === 'string' && data.active_author.toLowerCase() === actor.username.toLowerCase();
  if ((!editor && !author) || !['accepted', 'drafting', 'in_review', 'approved'].includes(data.review_status)) {
    throw new Error('Only the active author or an editor may manage images in a saved draft.');
  }
  return { octokit, repository, head, draft, body, inventory: mediaInventory(data.media_inventory), slug: articleSlug(filePath), identity: commitIdentity(user) };
}

export async function uploadArticleMedia(filePath: string, expectedSha: string, form: FormData) {
  const { octokit, repository, head, draft, inventory, slug, identity } = await editableMediaDraft(filePath, expectedSha);
  if (form.get('rightsConfirmed') !== 'true') throw new Error('Confirm permission to use the image and patient privacy before uploading.');
  const image = await attachmentImage(form);
  const { id, bytes } = image;
  if (inventory[id]) {
    // Reuse identical immutable bytes within this article.
    const stored = await readGitImage(octokit, repository, privateMediaFile(slug, id), head, id)
      ?? (inventory[id] === 'retained' ? await readGitImage(octokit, publicRepository, publicMediaFile(slug, id), 'main', id) : null);
    if (!stored) throw new Error('The registered image is missing. Remove its unused registration before importing it again.');
    return { ...draft, src: mediaPath(slug, id) };
  }
  if (Object.keys(inventory).length >= 20) throw new Error('Remove unused uploads before adding more images (20 per article).');
  const content = withMediaInventory(draft.content, { ...inventory, [id]: 'available' });
  // The image and its inventory entry are committed atomically against the
  // same branch head used for authorization. No orphaned live files on conflict.
  const article = Buffer.from(content);
  await commitFiles(octokit, repository, editorialBranch, head, [
    { path: filePath, bytes: article },
    { path: privateMediaFile(slug, id), bytes },
  ], 'Register private image upload', identity);
  return { content, sha: gitBlobSha(article), src: mediaPath(slug, id) };
}

export async function removeArticleMedia(filePath: string, expectedSha: string, id: string) {
  const { octokit, repository, head, draft, body, inventory, slug, identity } = await editableMediaDraft(filePath, expectedSha);
  const next = removeUnusedMedia(body, slug, inventory, id);
  const content = withMediaInventory(draft.content, next);
  const article = Buffer.from(content);
  const changes: { path: string; bytes: Buffer | null }[] = [{ path: filePath, bytes: article }];
  // Inherited public images have no private file. Never delete from the
  // public repository via this operation, even when removing their entry.
  const path = privateMediaFile(slug, id);
  if (await readGitImage(octokit, repository, path, head, id)) changes.push({ path, bytes: null });
  await commitFiles(octokit, repository, editorialBranch, head, changes, 'Remove unused draft image', identity);
  return { content, sha: gitBlobSha(article) };
}

export async function readArticleMedia(slug: string, id: string) {
  const path = `webapp/content/docs/editorial/${slug}.md`;
  assertArticlePath(path);
  mediaPath(slug, id);
  const { actor } = await editorialUser();
  const octokit = getOctokit();
  const { repository, sha: head } = await getEditorialStore(octokit);
  const draft = await readFile(octokit, repository, path, head);
  if (!draft || !canAccessEditorialDocument(draft.content, actor)) return null;
  const state = mediaInventory(matter(draft.content, {}).data.media_inventory)[id];
  if (!state) return null;
  return await readGitImage(octokit, repository, privateMediaFile(slug, id), head, id)
    ?? (state === 'retained' ? await readGitImage(octokit, publicRepository, publicMediaFile(slug, id), 'main', id) : null);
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
  content = trustedMediaDocument(initial.content, content, filePath);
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

export async function listEditorialArticles(cursor: EditorialBatch['nextCursor'] = null, limit = EDITORIAL_BATCH_SIZE): Promise<EditorialBatch> {
  const { actor } = await editorialUser();
  if (!Number.isSafeInteger(limit) || limit < 1 || limit > EDITORIAL_BATCH_SIZE) throw new Error('Invalid editorial batch size.');
  if (cursor !== null && (!Number.isSafeInteger(cursor.offset) || cursor.offset < 0 || typeof cursor.tree !== 'string')) {
    throw new Error('Invalid editorial cursor.');
  }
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
    if (!entry?.sha) {
      if (cursor) throw new Error('The editorial library has changed. Reload the dashboard.');
      return { articles: [], collections: [], nextCursor: null };
    }
    treeSha = entry.sha;
  }
  if (cursor && cursor.tree !== treeSha) throw new Error('The editorial library has changed. Reload the dashboard.');
  const files = (await getTree(treeSha)).flatMap(entry =>
    entry.type === 'blob' && entry.mode === '100644' && entry.path && /^[A-Za-z0-9][A-Za-z0-9_-]*\.md$/.test(entry.path)
      && entry.sha && /^[0-9a-f]{40}$/.test(entry.sha)
      ? [{ path: `${editorialDirectory}/${entry.path}`, sha: entry.sha }] : []);
  // Git tree order is stable for a pinned tree. Keep the same order across
  // requests so scrolling never reorders previously displayed cards.
  const offset = cursor?.offset ?? 0;
  const batch = files.slice(offset, offset + limit);
  const articles: EditorialBatch['articles'] = [];
  const collections: EditorialBatch['collections'] = [];
  if (!batch.length) return { articles, collections, nextCursor: null };
  type BlobResult = { text: string | null; isTruncated: boolean };
  const fields = batch.map((file, j) => `a${j}:object(oid:"${file.sha}"){... on Blob{text isTruncated}}`).join('\n');
  const { repository: blobs } = await octokit.graphql<{ repository: Record<string, BlobResult | null> }>(
    `query($owner:String!,$repo:String!){repository(owner:$owner,name:$repo){${fields}}}`,
    repository,
  );
  for (const [j, file] of batch.entries()) {
    const blob = blobs?.[`a${j}`];
    if (!blob || blob.isTruncated || typeof blob.text !== 'string') throw new Error(`GitHub returned incomplete article content: ${file.path}`);
    const { data, content } = matter(blob.text, {});
    if (!canAccessEditorialMetadata(data, actor)) continue;
    const article = { path: file.path, data: Object.fromEntries(dashboardFields.map(key => [key, data[key]])) as ArticleData };
    const collection = editorialCollectionMembership(article, content);
    if (collection) collections.push(collection);
    articles.push(article);
  }
  return { articles, collections, nextCursor: offset + batch.length < files.length ? { tree: treeSha, offset: offset + batch.length } : null };
}

export async function moveMarkdownFile(oldPath: string, newPath: string, content: string, message: string, expectedSha?: string | null) {
  validateCitationDocument(content);
  assertArticlePath(oldPath);
  assertArticlePath(newPath, 'articles');
  if (oldPath.replace('/editorial/', '/articles/') !== newPath) throw new Error('Invalid publication destination.');
  const { user, actor } = await editorialUser();
  if (!actor.roles.some(role => role === 'admin' || role === 'editor')) throw new Error('Only editors may publish articles.');
  const octokit = getOctokit();
  const { repository, sha: head } = await getEditorialStore(octokit);
  const draft = await readFile(octokit, repository, oldPath, head);
  if (!draft) throw new Error('Save the editorial draft before publishing.');
  assertExpectedRevision(draft.sha, expectedSha);
  content = trustedMediaDocument(draft.content, content, oldPath);
  content = await prepareEditorialDocument({ previous: draft.content, proposed: content, actor, publishing: true, reviewerRoles });
  const slug = articleSlug(oldPath);
  const inventory = mediaInventory(matter(draft.content, {}).data.media_inventory);
  const publishedInventory = publicationMedia(matter(content, {}).content, slug, inventory);
  content = withMediaInventory(content, publishedInventory);
  const identity = commitIdentity(user);

  // Resolve approved images at the immutable draft snapshot. A public
  // inherited image can be reused only from main with matching content hash.
  const publishBranch = `publish/${slug}`;
  let publicHead: string;
  try {
    publicHead = await branchHead(octokit, publicRepository, publishBranch);
  } catch (error) {
    if (!notFound(error)) throw error;
    publicHead = await branchHead(octokit, publicRepository, 'main');
    await octokit.rest.git.createRef({ ...publicRepository, ref: `refs/heads/${publishBranch}`, sha: publicHead });
  }
  // Check the current draft before exposing any approved content. Later edits
  // are protected by the conditional cleanup below.
  const latest = await readFile(octokit, repository, oldPath, editorialBranch);
  assertExpectedRevision(latest?.sha ?? null, draft.sha);
  const changes: { path: string; bytes: Buffer | null | (() => Promise<Buffer>) }[] = [{ path: newPath, bytes: Buffer.from(content) }];
  for (const id of Object.keys(publishedInventory)) {
    changes.push({
      path: publicMediaFile(slug, id),
      bytes: async () => {
        const image = await readGitImage(octokit, repository, privateMediaFile(slug, id), head, id)
          ?? (inventory[id] === 'retained' ? await readGitImage(octokit, publicRepository, publicMediaFile(slug, id), 'main', id) : null);
        if (!image) throw new Error('An approved image is missing from GitHub.');
        return image.bytes;
      },
    });
  }
  // Remove obsolete article-owned files from this publication branch. Main
  // remains unchanged until merge, and Git history retains prior versions.
  const previousPublicImages = await listGitImages(octokit, publicRepository, `webapp/public/media/${slug}`, publicHead);
  for (const id of previousPublicImages) {
    if (!publishedInventory[id]) changes.push({ path: publicMediaFile(slug, id), bytes: null });
  }
  // The public branch receives Markdown and every referenced image together.
  // Never copy draft directories or unreferenced uploads.
  await commitFiles(octokit, publicRepository, publishBranch, publicHead, changes, message || `Publish ${newPath}`, identity);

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
      title: `Publish: ${slug}`,
      head: publishBranch,
      base: 'main',
      body: `Automated PR for publishing article \`${slug}\` from ThaiOML Studio.`
    });

    await octokit.rest.pulls.requestReviewers({
      ...publicRepository,
      pull_number: pr.number,
      reviewers: ['p-sira']
    });
  }

  // Remove the exact published private draft and its owned image copies
  // together, after the public PR exists. Preserve concurrent edits.
  const cleanupHead = await branchHead(octokit, repository, editorialBranch);
  const current = await readFile(octokit, repository, oldPath, cleanupHead);
  assertExpectedRevision(current?.sha ?? null, draft.sha);
  const cleanup: { path: string; bytes: null }[] = [{ path: oldPath, bytes: null }];
  if (Object.keys(inventory).length) {
    const privateImages = await listGitImages(octokit, repository, `webapp/media/editorial/${slug}`, cleanupHead);
    for (const id of privateImages) {
      if (inventory[id]) cleanup.push({ path: privateMediaFile(slug, id), bytes: null });
    }
  }
  await commitFiles(octokit, repository, editorialBranch, cleanupHead, cleanup, `Remove draft after publication PR for ${newPath}`, identity);

  return { success: true, content, sha: undefined };
}
