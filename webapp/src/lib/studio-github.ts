import 'server-only';
import { ArticleInputError } from './article-input-error';

import { Octokit } from 'octokit';
import { clerkClient, currentUser } from '@clerk/nextjs/server';
import { parseArticleDocument, stringifyArticleDocument } from '@/lib/article-document';
import { validateCitationDocument } from '@/lib/citations';
import { articleSlug, removeUnusedMedia, mediaInventory, mediaPath, privateMediaFile, publicMediaFile, publicationMedia, validateArticleMedia, type MediaInventory } from '@/lib/article-media';
import { attachmentImage } from '@/lib/image-bytes';
import { gitBlobSha, listGitImages, readGitImage } from '@/lib/github-media';
import { commitEditorialFiles } from '@/lib/github-editorial-index';
import { editorialBranch, getEditorialRepository, githubToken, type Repository } from '@/lib/github-config';
import { canEditEditorialMetadata, canOverrideEditorialStage, editorialActor, editorialRoleFlags, names, rolesFromMetadata } from '@/lib/editorial-access';
import {
  assertArticlePath, assertExpectedRevision, canAccessEditorialDocument, draftFromPublished,
  prepareEditorialDocument, type ReviewRequest,
} from '@/lib/editorial-review';

const getOctokit = () => new Octokit({ auth: githubToken() });

async function getEditorialStore(octokit: Octokit) {
  const repository = getEditorialRepository();
  const { data } = await octokit.rest.repos.get(repository);
  if (!data.private || data.visibility !== 'private') throw new Error('The editorial repository must be private.');
  const { data: ref } = await octokit.rest.git.getRef({ ...repository, ref: `heads/${editorialBranch}` });
  return { repository, sha: ref.object.sha };
}

async function editorialUser() {
  const user = await currentUser();
  if (!user) throw new ArticleInputError('Unauthorized');
  const actor = editorialActor(user.id, user.publicMetadata);
  if (!editorialRoleFlags(actor.roles)) throw new ArticleInputError('Forbidden');
  return { user, actor };
}

async function reviewerRoles(userId: string) {
  const client = await clerkClient();
  const user = await client.users.getUser(userId);
  return rolesFromMetadata(user.publicMetadata);
}

async function withContributorNames(previous: string | null, content: string) {
  const { data, content: body } = parseArticleDocument(content);
  const saved = previous ? parseArticleDocument(previous).data.contributor_names : undefined;
  const ids = new Set([
    ...['active_author', 'assigned_editor', 'assigned_student_reviewers', 'assigned_reviewers', 'authors', 'editors', 'student_reviewers', 'reviewers']
      .flatMap(key => names(data[key])),
    ...data.review_history.flatMap((record: { reviewer: string; recorded_by: string }) => [record.reviewer, record.recorded_by]),
  ]);
  const labels: Record<string, string> = {};
  const missing = [...ids].filter(id => {
    const label = saved?.[id];
    if (typeof label !== 'string' || !label.trim()) return true;
    labels[id] = label;
    return false;
  });
  if (missing.length) {
    const client = await clerkClient();
    for (let offset = 0; offset < missing.length; offset += 100) {
      const userId = missing.slice(offset, offset + 100);
      const { data: users } = await client.users.getUserList({ userId, limit: userId.length });
      const byId = new Map(users.map(user => [user.id, user]));
      for (const id of userId) {
        const user = byId.get(id);
        if (!user) throw new ArticleInputError('Select an existing ThaiOML account for each contributor.');
        labels[id] = user.fullName || user.username || 'Contributor';
      }
    }
  }
  if (ids.size) data.contributor_names = labels;
  else delete data.contributor_names;
  return stringifyArticleDocument(body, data);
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

async function readEditorialSource(octokit: Octokit, repository: Repository, filePath: string, ref: string) {
  const draft = await readFile(octokit, repository, filePath, ref);
  if (draft) return { ...draft, draftSha: draft.sha };
  const publishedPath = filePath.replace(/^editorial\//, 'articles/');
  const published = await readFile(octokit, repository, publishedPath, ref);
  if (published) return { ...published, content: draftFromPublished(published.content), draftSha: undefined };
  return { content: null, sha: null, draftSha: undefined };
}

function withMediaInventory(content: string, inventory: MediaInventory) {
  const parsed = parseArticleDocument(content);
  if (Object.keys(inventory).length) parsed.data.media_inventory = inventory;
  else delete parsed.data.media_inventory;
  return stringifyArticleDocument(parsed.content, parsed.data);
}

function trustedMediaDocument(previous: string | null, proposed: string, filePath: string) {
  const inventory = mediaInventory(previous ? parseArticleDocument(previous).data.media_inventory : undefined);
  const parsed = parseArticleDocument(proposed);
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
  if (!draft) throw new ArticleInputError('Save the editorial draft before managing images.');
  assertExpectedRevision(draft.sha, expectedSha);
  const { data, content: body } = parseArticleDocument(draft.content);
  const editor = canEditEditorialMetadata(data, actor);
  const author = actor.roles.includes('author') && typeof data.active_author === 'string' && data.active_author === actor.userId;
  if ((!editor && !author) || !['accepted', 'drafting', 'in_review', 'approved'].includes(data.review_status)) {
    throw new ArticleInputError('Only the active author or an editor may manage images in a saved draft.');
  }
  return { octokit, repository, head, draft, body, inventory: mediaInventory(data.media_inventory), slug: articleSlug(filePath), identity: commitIdentity(user) };
}

export async function uploadArticleMedia(filePath: string, expectedSha: string, form: FormData) {
  const { octokit, repository, head, draft, inventory, slug, identity } = await editableMediaDraft(filePath, expectedSha);
  if (form.get('rightsConfirmed') !== 'true') throw new ArticleInputError('Confirm permission to use the image and patient privacy before uploading.');
  const image = await attachmentImage(form);
  const { id, bytes } = image;
  if (inventory[id]) {
    // Reuse identical immutable bytes within this article.
    const stored = await readGitImage(octokit, repository, privateMediaFile(slug, id), head, id)
      ?? (inventory[id] === 'retained' ? await readGitImage(octokit, repository, publicMediaFile(slug, id), head, id) : null);
    if (!stored) throw new ArticleInputError('The registered image is missing. Remove its unused registration before importing it again.');
    return { ...draft, src: mediaPath(slug, id) };
  }
  if (Object.keys(inventory).length >= 20) throw new ArticleInputError('Remove unused uploads before adding more images (20 per article).');
  const content = withMediaInventory(draft.content, { ...inventory, [id]: 'available' });
  // The image and its inventory entry are committed atomically against the
  // same branch head used for authorization. No orphaned live files on conflict.
  const article = Buffer.from(content);
  await commitEditorialFiles(octokit, repository, head, [
    { path: filePath, bytes: article },
    { path: privateMediaFile(slug, id), bytes },
  ], 'Register private image upload', identity);
  return { content, sha: gitBlobSha(article), src: mediaPath(slug, id) };
}

export async function removeArticleMedia(filePath: string, expectedSha: string, id: string, report: (stage: string) => void = () => {}) {
  const { octokit, repository, head, draft, body, inventory, slug, identity } = await editableMediaDraft(filePath, expectedSha);
  const next = removeUnusedMedia(body, slug, inventory, id);
  const content = withMediaInventory(draft.content, next);
  const article = Buffer.from(content);
  const changes: { path: string; bytes: Buffer | null }[] = [{ path: filePath, bytes: article }];
  // Inherited public images have no private file. Never delete from the
  // published media via this operation, even when removing their entry.
  const path = privateMediaFile(slug, id);
  if (await readGitImage(octokit, repository, path, head, id)) changes.push({ path, bytes: null });
  report('write the editorial draft');
  await commitEditorialFiles(octokit, repository, head, changes, 'Remove unused draft image', identity);
  return { content, sha: gitBlobSha(article) };
}

export async function readArticleMedia(slug: string, id: string) {
  const path = `editorial/${slug}.md`;
  assertArticlePath(path);
  mediaPath(slug, id);
  const { actor } = await editorialUser();
  const octokit = getOctokit();
  const { repository, sha: head } = await getEditorialStore(octokit);
  const draft = await readFile(octokit, repository, path, head);
  if (!draft || !canAccessEditorialDocument(draft.content, actor)) return null;
  const state = mediaInventory(parseArticleDocument(draft.content).data.media_inventory)[id];
  if (!state) return null;
  return await readGitImage(octokit, repository, privateMediaFile(slug, id), head, id)
    ?? (state === 'retained' ? await readGitImage(octokit, repository, publicMediaFile(slug, id), head, id) : null);
}

export async function saveMarkdownFile(filePath: string, content: string, message: string, expectedSha?: string | null, reviewRequest?: ReviewRequest, report: (stage: string) => void = () => {}) {
  validateCitationDocument(content);
  assertArticlePath(filePath);
  const { user, actor } = await editorialUser();

  const octokit = getOctokit();
  const { repository, sha: head } = await getEditorialStore(octokit);
  // Reject unauthorized or stale changes before any branch mutations.
  const initial = await readEditorialSource(octokit, repository, filePath, head);
  assertExpectedRevision(initial.sha, expectedSha);
  if (initial.content && !canAccessEditorialDocument(initial.content, actor, !initial.draftSha)) {
    throw new ArticleInputError('You are not assigned to this article.');
  }
  if (reviewRequest && !initial.draftSha) throw new ArticleInputError('Save the editorial draft before recording a review.');
  content = trustedMediaDocument(initial.content, content, filePath);
  content = await prepareEditorialDocument({ previous: initial.content, proposed: content, actor, request: reviewRequest, reviewerRoles });
  content = await withContributorNames(initial.content, content);

  const article = Buffer.from(content);
  report('write the editorial draft');
  await commitEditorialFiles(octokit, repository, head, [{ path: filePath, bytes: article }],
    message || `Update ${filePath}`, commitIdentity(user));
  return { success: true, content, sha: gitBlobSha(article) };
}

export async function getMarkdownFile(filePath: string) {
  const { actor } = await editorialUser();
  assertArticlePath(filePath);
  const octokit = getOctokit();
  const { repository, sha: head } = await getEditorialStore(octokit);
  const { content, sha, draftSha } = await readEditorialSource(octokit, repository, filePath, head);
  if (content !== null && !canAccessEditorialDocument(content, actor, !draftSha)) {
    return { content: null, sha: null, isStaged: false, forbidden: true };
  }
  return { content, sha, isStaged: Boolean(draftSha), forbidden: false };
}

export async function moveMarkdownFile(oldPath: string, newPath: string, content: string, message: string, expectedSha?: string | null, report: (stage: string) => void = () => {}) {
  validateCitationDocument(content);
  assertArticlePath(oldPath);
  assertArticlePath(newPath, 'articles');
  if (oldPath.replace(/^editorial\//, 'articles/') !== newPath) throw new ArticleInputError('Invalid publication destination.');
  const { user, actor } = await editorialUser();
  if (!editorialRoleFlags(actor.roles)?.isEditor) throw new ArticleInputError('Only editors may publish articles.');
  const octokit = getOctokit();
  const { repository, sha: head } = await getEditorialStore(octokit);
  const source = await readEditorialSource(octokit, repository, oldPath, head);
  if (!source.draftSha && !canOverrideEditorialStage(actor.roles)) throw new ArticleInputError('Save the editorial draft before publishing.');
  assertExpectedRevision(source.sha, expectedSha);
  content = trustedMediaDocument(source.content, content, oldPath);
  content = await prepareEditorialDocument({ previous: source.content, proposed: content, actor, publishing: true, reviewerRoles });
  content = await withContributorNames(source.content, content);
  const slug = articleSlug(oldPath);
  const inventory = mediaInventory(source.content ? parseArticleDocument(source.content).data.media_inventory : undefined);
  const publishedInventory = publicationMedia(parseArticleDocument(content).content, slug, inventory);
  content = withMediaInventory(content, publishedInventory);
  const identity = commitIdentity(user);

  // Everything is resolved against one immutable content-repository commit.
  // The non-forced ref update publishes the article, its figures, the draft
  // removal and the updated index together, or none of them.
  const article = Buffer.from(content);
  const changes: { path: string; bytes: Buffer | null | (() => Promise<Buffer>) }[] = [
    { path: newPath, bytes: article },
    ...(source.draftSha ? [{ path: oldPath, bytes: null }] : []),
  ];
  for (const id of Object.keys(publishedInventory)) {
    changes.push({
      path: publicMediaFile(slug, id),
      bytes: async () => {
        const image = await readGitImage(octokit, repository, privateMediaFile(slug, id), head, id)
          ?? (inventory[id] === 'retained' ? await readGitImage(octokit, repository, publicMediaFile(slug, id), head, id) : null);
        if (!image) throw new ArticleInputError('A publication image is missing from GitHub.');
        return image.bytes;
      },
    });
  }
  for (const id of await listGitImages(octokit, repository, `media/articles/${slug}`, head)) {
    if (!publishedInventory[id]) changes.push({ path: publicMediaFile(slug, id), bytes: null });
  }
  if (Object.keys(inventory).length) {
    for (const id of await listGitImages(octokit, repository, `media/editorial/${slug}`, head)) {
      if (inventory[id]) changes.push({ path: privateMediaFile(slug, id), bytes: null });
    }
  }
  report('publish the article');
  await commitEditorialFiles(octokit, repository, head, changes, message || `Publish ${newPath}`, identity);
  return { success: true, content, sha: gitBlobSha(article) };
}
