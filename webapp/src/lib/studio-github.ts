import 'server-only';
import { ArticleInputError } from './article-input-error';
import { createHmac, timingSafeEqual } from 'node:crypto';

import { Octokit } from 'octokit';
import { clerkClient, currentUser } from '@clerk/nextjs/server';
import { type ArticleDocument, parseArticleDocument, parseHistoricalArticleDocument, stringifyArticleDocument } from '@/lib/article-document';
import { readArticleFrontmatter } from '@/lib/article-frontmatter';
import { validateCitationDocument } from '@/lib/citations';
import { articleSlug, removeUnusedMedia, mediaInventory, mediaPath, privateMediaFile, publicMediaFile, publicationMedia, referencedMedia, validateArticleMedia, type MediaInventory } from '@/lib/article-media';
import { attachmentImage } from '@/lib/image-bytes';
import { branchHead, EditorialBranchChangedError, gitBlobSha, listGitImages, readGitBlob, readGitImage, type GitChange } from '@/lib/github-media';
import { upstreamStatus } from '@/lib/github-query';
import { commitEditorialFiles } from '@/lib/github-editorial-index';
import { editorialBranch, getEditorialRepository, githubToken, type Repository } from '@/lib/github-config';
import { canAccessEditorialMetadata, canEditEditorialMetadata, canOverrideEditorialStage, editorialActor, editorialRoleFlags, names, rolesFromMetadata } from '@/lib/editorial-access';
import {
  assertArticlePath, assertExpectedRevision, canAccessEditorialDocument, draftFromPublished,
  prepareEditorialDocument, articleRevisionFingerprint, legacyArticleRevisionFingerprint, legacySnomedRevisionFingerprints,
  preDeclarationRevisionFingerprints, type ReviewRequest,
} from '@/lib/editorial-review';
import { latestArticleReview } from '@/lib/editorial';
import type { ArticleComparison, ArticleComparisonBase, ArticleRevisionPage } from '@/lib/article-comparison';
import type { PublishedVersion } from '@/lib/article-publication-index';
import articleVersions from '../../.source/article-versions.json';
import { stripArticleTitle } from '@/lib/article-title';

const getOctokit = () => new Octokit({
  auth: githubToken(),
  // Writes are already sequential. Avoid Octokit's cross-request timer queue
  // in Workers and surface rate limits and ambiguous branch writes directly.
  retry: { enabled: false },
  throttle: { enabled: false },
});

async function getEditorialStore(octokit: Octokit) {
  const repository = getEditorialRepository();
  const [{ data }, sha] = await Promise.all([
    octokit.rest.repos.get(repository),
    branchHead(octokit, repository, editorialBranch),
  ]);
  if (!data.private || data.visibility !== 'private') throw new Error('The editorial repository must be private.');
  return { repository, sha };
}

async function editorialUser() {
  const user = await currentUser();
  if (!user) throw new ArticleInputError('Your Studio session has expired. Sign in again before retrying.', 401);
  const actor = editorialActor(user.id, user.publicMetadata);
  if (!editorialRoleFlags(actor.roles)) throw new ArticleInputError('Your account needs an editorial role to use Studio.', 403);
  return { user, actor };
}

async function reviewerRoles(userId: string) {
  const client = await clerkClient();
  const user = await client.users.getUser(userId).catch(error => {
    if (upstreamStatus(error) === 404) throw new ArticleInputError('The selected reviewer’s account no longer exists. Update the reviewer assignment.');
    throw error;
  });
  return rolesFromMetadata(user.publicMetadata);
}

async function withContributorNames(previous: ArticleDocument | null, { data, content: body }: ArticleDocument) {
  const saved = previous?.data.contributor_names;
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

async function readFile(octokit: Octokit, repository: Repository, path: string, ref: string) {
  const file = await octokit.rest.repos.getContent({
    ...repository, path, ref, headers: { accept: 'application/vnd.github.object+json' },
  }).catch(error => {
    if (upstreamStatus(error) === 404) return null;
    throw error;
  });
  if (!file) return null;
  const { data } = file;
  if (Array.isArray(data) || data.type !== 'file') throw new Error('The article path does not point to a file.');
  const bytes = data.encoding === 'none' ? await readGitBlob(octokit, repository, data.sha) : Buffer.from(data.content, 'base64');
  return { content: bytes.toString('utf8'), sha: data.sha };
}

async function readEditorialSource(octokit: Octokit, repository: Repository, filePath: string, ref: string) {
  const draft = await readFile(octokit, repository, filePath, ref);
  if (draft) return { ...draft, draftSha: draft.sha };
  const publishedPath = filePath.replace(/^editorial\//, 'articles/');
  const published = await readFile(octokit, repository, publishedPath, ref);
  if (published) return { ...published, content: draftFromPublished(published.content), draftSha: undefined };
  return { content: null, sha: null, draftSha: undefined };
}

function withMediaInventory(document: ArticleDocument, inventory: MediaInventory) {
  if (Object.keys(inventory).length) document.data.media_inventory = inventory;
  else delete document.data.media_inventory;
  return document;
}

// A comparison is pinned by the server, never by an arbitrary client-provided
// Git reference. Bind the token to the repository, article and Clerk account.
const mediaRevisionPattern = /^(v1\.(draft|published)\.([a-f0-9]{40}))\.([a-f0-9]{64})$/;

function mediaRevisionSignature(repository: Repository, userId: string, slug: string, snapshot: string) {
  return createHmac('sha256', githubToken()).update(JSON.stringify(['thaioml-comparison-media', repository.owner, repository.repo, userId, slug, snapshot])).digest('hex');
}

function comparisonMediaRevision(repository: Repository, userId: string, path: string, commit: string | undefined, source: string) {
  // Revisions without managed images need no token. Delivery checks actual
  // Markdown image nodes; this cheap prefilter does not authorize any image.
  if (!source.includes('/api/media/')) return undefined;
  // Older manifests may lack the commit. The text remains usable; the
  // historical renderer displays a missing-image placeholder without a token.
  if (!commit || !/^[a-f0-9]{40}$/.test(commit)) return undefined;
  const snapshot = `v1.${path.startsWith('articles/') ? 'published' : 'draft'}.${commit}`;
  return `${snapshot}.${mediaRevisionSignature(repository, userId, articleSlug(path), snapshot)}`;
}

type SavedArticle = { content: string; sha: string; mediaRevision?: string };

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
  const document = parseArticleDocument(draft.content);
  const { data } = document;
  const editor = canEditEditorialMetadata(data, actor);
  const author = actor.roles.includes('author') && typeof data.active_author === 'string' && data.active_author === actor.userId;
  if ((!editor && !author) || !['accepted', 'drafting', 'in_review', 'approved'].includes(data.review_status)) {
    throw new ArticleInputError('Only the active author or an editor may manage images in a saved draft.');
  }
  return { octokit, repository, head, draft, document, inventory: mediaInventory(data.media_inventory), slug: articleSlug(filePath), identity: commitIdentity(user), userId: actor.userId };
}

export async function uploadArticleMedia(filePath: string, expectedSha: string, form: FormData): Promise<SavedArticle & { src: string }> {
  const { octokit, repository, head, draft, document, inventory, slug, identity, userId } = await editableMediaDraft(filePath, expectedSha);
  if (form.get('rightsConfirmed') !== 'true') throw new ArticleInputError('Confirm permission to use the image and patient privacy before uploading.');
  const image = await attachmentImage(form);
  const { id, bytes } = image;
  if (inventory[id]) {
    // Reuse identical immutable bytes within this article.
    const stored = await readGitImage(octokit, repository, privateMediaFile(slug, id), head, id)
      ?? (inventory[id] === 'retained' ? await readGitImage(octokit, repository, publicMediaFile(slug, id), head, id) : null);
    if (!stored) throw new ArticleInputError('The registered image is missing. Remove its unused registration before importing it again.');
    return { ...draft, src: mediaPath(slug, id), mediaRevision: comparisonMediaRevision(repository, userId, filePath, head, draft.content) };
  }
  if (Object.keys(inventory).length >= 20) throw new ArticleInputError('Remove unused uploads before adding more images (20 per article).');
  withMediaInventory(document, { ...inventory, [id]: 'available' });
  const content = stringifyArticleDocument(document.content, document.data);
  // The image and its inventory entry are committed atomically against the
  // same branch head used for authorization. No orphaned live files on conflict.
  const commit = await commitEditorialFiles(octokit, repository, head, [
    { path: filePath, content },
    { path: privateMediaFile(slug, id), bytes },
  ], 'Register private image upload', identity);
  return { content, sha: gitBlobSha(Buffer.from(content)), src: mediaPath(slug, id), mediaRevision: comparisonMediaRevision(repository, userId, filePath, commit, content) };
}

export async function removeArticleMedia(filePath: string, expectedSha: string, id: string, report: (stage: string) => void = () => {}): Promise<SavedArticle> {
  const { octokit, repository, head, document, inventory, slug, identity, userId } = await editableMediaDraft(filePath, expectedSha);
  withMediaInventory(document, removeUnusedMedia(document.content, slug, inventory, id));
  const content = stringifyArticleDocument(document.content, document.data);
  const changes: GitChange[] = [{ path: filePath, content }];
  // Inherited public images have no private file. Never delete from the
  // published media via this operation, even when removing their entry.
  const path = privateMediaFile(slug, id);
  if (await readGitImage(octokit, repository, path, head, id)) changes.push({ path, bytes: null });
  const commit = await commitEditorialFiles(octokit, repository, head, changes, 'Remove unused draft image', identity, report);
  return { content, sha: gitBlobSha(Buffer.from(content)), mediaRevision: comparisonMediaRevision(repository, userId, filePath, commit, content) };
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

export async function readHistoricalArticleMedia(slug: string, id: string, revision: string) {
  mediaPath(slug, id);
  const match = mediaRevisionPattern.exec(revision);
  if (!match) return null;
  const [, snapshot, kind, commit, signature] = match;
  const filePath = `editorial/${slug}.md`;
  const { octokit, repository, actor, publishedPath } = await authorizedComparisonSource(filePath);
  const expected = mediaRevisionSignature(repository, actor.userId, slug, snapshot);
  if (!timingSafeEqual(Buffer.from(signature, 'hex'), Buffer.from(expected, 'hex'))) return null;
  const file = await readFile(octokit, repository, kind === 'draft' ? filePath : publishedPath, commit);
  if (!file) return null;
  const { content, data } = parseHistoricalArticleDocument(file.content);
  if (!referencedMedia(content, slug, false).includes(id)) return null;
  if (kind === 'published') {
    if (data.review_status !== 'published') return null;
    return readGitImage(octokit, repository, publicMediaFile(slug, id), commit, id);
  }
  const state = mediaInventory(data.media_inventory)[id];
  if (!state) return null;
  return await readGitImage(octokit, repository, privateMediaFile(slug, id), commit, id)
    ?? (state === 'retained' ? await readGitImage(octokit, repository, publicMediaFile(slug, id), commit, id) : null);
}

export async function saveMarkdownFile(filePath: string, content: string, message: string, expectedSha?: string | null, reviewRequest?: ReviewRequest, report: (stage: string) => void = () => {}): Promise<SavedArticle & { success: boolean }> {
  const proposed = validateCitationDocument(content);
  assertArticlePath(filePath);
  const { user, actor } = await editorialUser();
  report('open the private content repository');
  const octokit = getOctokit();
  const { repository, sha } = await getEditorialStore(octokit);
  const saveAt = async (head: string) => {
    report('read the saved article');
    const initial = await readEditorialSource(octokit, repository, filePath, head);
    assertExpectedRevision(initial.sha, expectedSha);
    const previous = initial.content ? parseArticleDocument(initial.content) : null;
    const canAccess = initial.draftSha ? canAccessEditorialMetadata : canEditEditorialMetadata;
    if (previous && !canAccess(previous.data, actor)) {
      throw new ArticleInputError('You are not assigned to this article.');
    }
    if (reviewRequest && !initial.draftSha) throw new ArticleInputError('Save the editorial draft before recording a review.');
    report('validate contributor and review details');
    const inventory = mediaInventory(previous?.data.media_inventory);
    validateArticleMedia(proposed.content, articleSlug(filePath), inventory, previous?.content ?? '');
    const prepared = await prepareEditorialDocument({ previous, proposed, actor, request: reviewRequest, reviewerRoles, reviewSourceCommit: head });
    const canonical = await withContributorNames(previous, withMediaInventory(prepared, inventory));
    if (initial.draftSha && canonical === initial.content) {
      return { success: true, content: canonical, sha: initial.draftSha, mediaRevision: comparisonMediaRevision(repository, actor.userId, filePath, head, canonical) };
    }
    const commit = await commitEditorialFiles(octokit, repository, head, [{ path: filePath, content: canonical }],
      message || `Update ${filePath}`, commitIdentity(user), report);
    return { success: true, content: canonical, sha: gitBlobSha(Buffer.from(canonical)), mediaRevision: comparisonMediaRevision(repository, actor.userId, filePath, commit, canonical) };
  };
  try {
    return await saveAt(sha);
  } catch (error) {
    if (!(error instanceof EditorialBranchChangedError)) throw error;
    return saveAt(error.head);
  }
}

export async function getMarkdownFile(filePath: string): Promise<{ content: string | null; sha: string | null; isStaged: boolean; forbidden: boolean; mediaRevision?: string | null }> {
  const { actor } = await editorialUser();
  assertArticlePath(filePath);
  const octokit = getOctokit();
  const { repository, sha: head } = await getEditorialStore(octokit);
  const { content, sha, draftSha } = await readEditorialSource(octokit, repository, filePath, head);
  if (content !== null && !canAccessEditorialDocument(content, actor, !draftSha)) {
    return { content: null, sha: null, isStaged: false, forbidden: true, mediaRevision: null };
  }
  const sourcePath = draftSha ? filePath : filePath.replace(/^editorial\//, 'articles/');
  return { content, sha, isStaged: Boolean(draftSha), forbidden: false,
    mediaRevision: content === null ? null : comparisonMediaRevision(repository, actor.userId, sourcePath, head, content) ?? null };
}

async function authorizedComparisonSource(filePath: string) {
  assertArticlePath(filePath);
  const { actor } = await editorialUser();
  const octokit = getOctokit();
  const { repository, sha: head } = await getEditorialStore(octokit);
  const publishedPath = filePath.replace(/^editorial\//, 'articles/');
  const draft = await readFile(octokit, repository, filePath, head);
  const source = draft ?? await readFile(octokit, repository, publishedPath, head);
  if (!source) {
    throw new ArticleInputError('The article is unavailable or you do not have access.', 403);
  }
  const { data } = readArticleFrontmatter(source.content);
  if (!(draft ? canAccessEditorialMetadata(data, actor) : canEditEditorialMetadata(data, actor))) {
    throw new ArticleInputError('The article is unavailable or you do not have access.', 403);
  }
  return { octokit, repository, head, publishedPath, draft, source, data, actor };
}

const revisionPageSize = 20;

function deployedVersions(filePath: string): readonly PublishedVersion[] {
  const file = filePath.slice('editorial/'.length);
  const index: Record<string, PublishedVersion[]> = articleVersions;
  return Object.hasOwn(index, file) ? index[file] : [];
}

export async function listArticleRevisions(filePath: string, page: number): Promise<ArticleRevisionPage> {
  if (!Number.isSafeInteger(page) || page < 1) throw new ArticleInputError('Invalid article history page.');
  await authorizedComparisonSource(filePath);
  const versions = deployedVersions(filePath);
  const end = Math.max(0, versions.length - (page - 1) * revisionPageSize);
  const start = Math.max(0, end - revisionPageSize);
  return {
    revisions: versions.slice(start, end).reverse().map(({ version, date }) => ({ version, date })),
    hasMore: start > 0,
  };
}

export async function loadArticleRevision(filePath: string, version: number): Promise<ArticleComparison | null> {
  if (!Number.isSafeInteger(version) || version < 1) throw new ArticleInputError('Invalid comparison revision.');
  const { octokit, repository, actor, publishedPath } = await authorizedComparisonSource(filePath);
  // Only the build-time published version for this authorized exact path is
  // eligible for lookup. No client-supplied Git identifiers are accepted.
  const member = deployedVersions(filePath).find(candidate => candidate.version === version);
  if (!member) return null;
  const bytes = await readGitBlob(octokit, repository, member.oid).catch(error => {
    if (upstreamStatus(error) === 404) return null;
    throw error;
  });
  if (!bytes) return null;
  const { content, data } = parseHistoricalArticleDocument(bytes.toString('utf8'));
  if (data.review_status !== 'published') return null;
  return { body: stripArticleTitle(content, data.title), title: typeof data.title === 'string' ? data.title : undefined,
    mediaRevision: comparisonMediaRevision(repository, actor.userId, publishedPath, member.commit, content) };
}

/** Resolve comparison targets from the authorized article at a pinned Git head.
 * Review fingerprints describe content, not Git objects, so verify the
 * fingerprint of a historical file rather than treating it as a blob SHA.
 */
export async function getArticleComparison(filePath: string, base: ArticleComparisonBase): Promise<ArticleComparison | null> {
  if (base !== 'published' && base !== 'reviewed') throw new ArticleInputError('Invalid comparison revision.');
  const { octokit, repository, head, publishedPath, draft, source, data, actor } = await authorizedComparisonSource(filePath);
  if (base === 'published') {
    const published = draft ? await readFile(octokit, repository, publishedPath, head) : source;
    if (!published) return null;
    const { content, data } = parseArticleDocument(published.content);
    return { body: stripArticleTitle(content, data.title), title: typeof data.title === 'string' ? data.title : undefined,
      mediaRevision: comparisonMediaRevision(repository, actor.userId, publishedPath, head, content) };
  }

  const review = latestArticleReview(data.review_history);
  if (!review) return null;
  const match = (content: string, path: string, commit: string) => {
    const { content: body, data } = parseHistoricalArticleDocument(content);
    return articleRevisionFingerprint(body, data) === review.revision || legacyArticleRevisionFingerprint(body, data) === review.revision
      || legacySnomedRevisionFingerprints(body, data).includes(review.revision) || preDeclarationRevisionFingerprints(body, data).includes(review.revision)
      ? { body: stripArticleTitle(body, data.title), title: typeof data.title === 'string' ? data.title : undefined, reviewedAt: review.reviewed_at,
        mediaRevision: comparisonMediaRevision(repository, actor.userId, path, commit, body) } : null;
  };

  // New review records identify the exact commit of the confirmed saved draft.
  // Resolve the same article path at that commit; never accept a client ref.
  if (typeof review.source_commit === 'string' && /^[a-f0-9]{40}$/.test(review.source_commit)) {
    const file = await readFile(octokit, repository, filePath, review.source_commit);
    const result = file && match(file.content, filePath, review.source_commit);
    if (result) return result;
    throw new ArticleInputError('The recorded reviewed revision could not be verified.');
  }

  // A review confirms the saved revision that existed when it was recorded.
  // Restrict legacy lookups to that instant and a small number of candidates:
  // Git commit timestamps have second precision, so adjacent saves can tie.
  // Never scan an unbounded history inside a Worker request.
  const until = new Date(review.reviewed_at).toISOString();
  const checked = new Set<string>();
  for (const path of [filePath, publishedPath]) {
    const { data: commits } = await octokit.rest.repos.listCommits({
      ...repository, sha: head, path, until, per_page: 2,
    });
    for (const commit of commits.slice(0, 2)) {
      const file = await readFile(octokit, repository, path, commit.sha);
      if (!file || checked.has(file.sha)) continue;
      checked.add(file.sha);
      const result = match(file.content, path, commit.sha);
      if (result) return result;
    }
  }
  throw new ArticleInputError('The exact reviewed revision could not be located near its recorded review date.');
}

export async function moveMarkdownFile(oldPath: string, newPath: string, content: string, message: string, expectedSha?: string | null, report: (stage: string) => void = () => {}): Promise<SavedArticle & { success: boolean }> {
  const proposed = validateCitationDocument(content);
  assertArticlePath(oldPath);
  assertArticlePath(newPath, 'articles');
  if (oldPath.replace(/^editorial\//, 'articles/') !== newPath) throw new ArticleInputError('Invalid publication destination.');
  const { user, actor } = await editorialUser();
  if (!editorialRoleFlags(actor.roles)?.isEditor) throw new ArticleInputError('Only editors may publish articles.');
  report('open the private content repository');
  const octokit = getOctokit();
  const { repository, sha: head } = await getEditorialStore(octokit);
  report('read the saved article');
  const source = await readEditorialSource(octokit, repository, oldPath, head);
  if (!source.draftSha && !canOverrideEditorialStage(actor.roles)) throw new ArticleInputError('Save the editorial draft before publishing.');
  assertExpectedRevision(source.sha, expectedSha);
  report('validate contributor and review details');
  const previous = source.content ? parseArticleDocument(source.content) : null;
  const slug = articleSlug(oldPath);
  const inventory = mediaInventory(previous?.data.media_inventory);
  const publishedInventory = publicationMedia(proposed.content, slug, inventory, previous?.content ?? '');
  const prepared = await prepareEditorialDocument({ previous, proposed, actor, publishing: true, reviewerRoles });
  content = await withContributorNames(previous, withMediaInventory(prepared, publishedInventory));
  const identity = commitIdentity(user);

  // Everything is resolved against one immutable content-repository commit.
  // The non-forced ref update publishes the article, its figures, the draft
  // removal and the updated index together, or none of them.
  const changes: GitChange[] = [
    { path: newPath, content },
    ...(source.draftSha ? [{ path: oldPath, bytes: null }] : []),
  ];
  report('prepare images for publication');
  for (const id of Object.keys(publishedInventory)) {
    changes.push({
      path: publicMediaFile(slug, id),
      bytes: async () => {
        const image = await readGitImage(octokit, repository, privateMediaFile(slug, id), head, id)
          ?? (inventory[id] === 'retained' ? await readGitImage(octokit, repository, publicMediaFile(slug, id), head, id) : null);
        if (!image) throw new ArticleInputError('An image used in this article is missing from GitHub. Restore or remove the broken image before publishing.');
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
  const commit = await commitEditorialFiles(octokit, repository, head, changes, message || `Publish ${newPath}`, identity, report);
  return { success: true, content, sha: gitBlobSha(Buffer.from(content)), mediaRevision: comparisonMediaRevision(repository, actor.userId, newPath, commit, content) };
}
