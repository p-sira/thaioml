import publishedConcepts from '../../.source/published-concepts.json';
import type { Octokit } from 'octokit';
import { buildEditorialIndex, indexedDraft, type DraftTree } from './editorial-index-build';
import { draftFilename, editorialDirectory, gitOid, indexDirectory, indexJson, isEditorialDraftPath, manifestPath, maxIndexDeltaEntries, parseManifest, shardPath, type IndexEntry, type IndexManifest } from './editorial-index';
import { editorialBranch, githubToken, type Repository } from './github-config';
import { blobText, githubQuery, type GitHubTextBlob } from './github-query';
import { commitFiles, gitBlobSha, readGitBlob, type CommitIdentity, type GitChange, type GitTree } from './github-media';
import { ArticleInputError } from './article-input-error';
import { readArticleFrontmatter } from './article-frontmatter';
import { articleConceptId } from './terminology';

const textBlobBatchSize = 50;
const indexWorkLimit = { pages: 4, drafts: 10 };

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

async function readTextBlobs(client: Octokit, repository: Repository, files: DraftTree['files']) {
  const fields = files.map(({ oid }, index) => `a${index}:object(oid:"${oid}"){... on Blob{text isTruncated}}`).join('\n');
  const blobs = await githubQuery<Record<string, GitHubTextBlob | null>>(
    `query($owner:String!,$repo:String!){repository(owner:$owner,name:$repo){${fields}}}`, repository, githubToken(),
  );
  const texts = [];
  for (const [index, file] of files.entries()) {
    texts.push(blobText(blobs[`a${index}`]) ?? (await readGitBlob(client, repository, file.oid)).toString('utf8'));
  }
  return texts;
}

async function readDrafts(client: Octokit, repository: Repository, files: DraftTree['files'], changed: Map<string, string>) {
  const texts = new Map(changed);
  const missing = files.filter(file => !texts.has(file.name));
  for (let i = 0; i < missing.length; i += textBlobBatchSize) {
    const batch = missing.slice(i, i + textBlobBatchSize);
    const contents = await readTextBlobs(client, repository, batch);
    batch.forEach((file, index) => texts.set(file.name, contents[index]));
  }
  return files.map(file => {
    const text = texts.get(file.name);
    if (text === undefined) throw new Error('Missing editorial draft content.');
    return text;
  });
}

async function checkPublishedConcept(client: Octokit, repository: Repository, baseTree: string, destination: string, content: string) {
  const concept = articleConceptId(readArticleFrontmatter(content).data);
  if (!concept) return;
  const directory = (await readTree(client, repository, baseTree)).find(entry => entry.path === 'articles');
  if (!directory) return;
  if (directory.type !== 'tree' || !directory.sha || !gitOid.test(directory.sha)) {
    throw new Error('GitHub returned an invalid published article tree.');
  }
  const known: Record<string, string | null> = publishedConcepts;
  const duplicate = (name: string) => {
    throw new ArticleInputError(`SNOMED CT concept ${concept} is already published in articles/${name}. Revise the existing article or select a different concept before publishing.`);
  };
  const files = (await readTree(client, repository, directory.sha)).flatMap(({ path, sha, mode, type }) => {
    if (!path || !draftFilename.test(path) || `articles/${path}` === destination || type !== 'blob' || mode !== '100644') return [];
    if (!sha || !gitOid.test(sha)) throw new Error('GitHub returned an invalid published article blob.');
    // Only reuse metadata for byte-identical blobs in the pinned live tree.
    if (Object.hasOwn(known, sha)) {
      if (known[sha] === concept) duplicate(path);
      return [];
    }
    return [{ name: path, oid: sha }];
  });
  for (let i = 0; i < files.length; i += textBlobBatchSize) {
    const batch = files.slice(i, i + textBlobBatchSize);
    const contents = await readTextBlobs(client, repository, batch);
    for (const [index, text] of contents.entries()) {
      const { data } = readArticleFrontmatter(text);
      if (data.review_status === 'published' && articleConceptId(data) === concept) {
        duplicate(batch[index].name);
      }
    }
  }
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

/** The staged Git tree differs from its pinned parent only by these changes. */
function indexDelta(manifest: IndexManifest, parent: string | null, tree: string | null, changes: GitChange[]) {
  if (manifest.tree !== parent && manifest.delta?.tree !== parent) return null;
  if ((tree !== null && !gitOid.test(tree)) || (parent !== null && !gitOid.test(parent))) return null;
  const drafts = changes.filter(change => change.path === editorialDirectory || change.path.startsWith(`${editorialDirectory}/`));
  if (!drafts.length || drafts.some(change => !isEditorialDraftPath(change.path) || (change.content === undefined && change.bytes !== null))) return null;
  const prior = manifest.tree === parent ? undefined : manifest.delta;
  const entries = new Map<string, IndexEntry | null>(prior?.removed.map(path => [path, null]));
  for (const entry of prior?.entries ?? []) entries.set(entry.path, entry);
  for (const change of drafts) entries.set(change.path, change.content === undefined ? null : indexedDraft(change.path, change.content));
  if (entries.size > maxIndexDeltaEntries) return null;
  const delta = tree === manifest.tree ? undefined : {
    tree, removed: [...entries].filter(([, entry]) => entry === null).map(([path]) => path),
    entries: [...entries.values()].filter((entry): entry is IndexEntry => entry !== null),
  };
  return [{ path: manifestPath, content: indexJson({ ...manifest, delta }) }];
}

export async function commitEditorialFiles(
  client: Octokit, repository: Repository, head: string, changes: GitChange[], message: string, identity: CommitIdentity,
  report?: (stage: string) => void,
  index?: { baseTree: string; editorialTree: string | null; manifest: IndexManifest | null; previousDraft?: string },
) {
  report?.('stage the article changes');
  let baseTree: string;
  let manifest: IndexManifest | null;
  if (index) {
    ({ baseTree, manifest } = index);
  } else {
    const [{ data: parent }, file] = await Promise.all([
      client.rest.git.getCommit({ ...repository, commit_sha: head }),
      indexContent(client, repository, manifestPath, head),
    ]);
    baseTree = parent.tree.sha;
    manifest = parseManifest(file && !Array.isArray(file) && file.type === 'file' && file.encoding === 'base64'
      ? Buffer.from(file.content, 'base64').toString('utf8') : null);
  }
  for (const change of changes) {
    if (change.content !== undefined && change.path.startsWith('articles/')) {
      report?.('check the published SNOMED CT concepts');
      await checkPublishedConcept(client, repository, baseTree, change.path, change.content);
    }
  }
  return commitFiles(client, repository, editorialBranch, { head, baseTree }, changes, message, identity, async stagedTree => {
    const [change] = changes;
    const summaryUnchanged = index?.editorialTree && manifest?.tree === index.editorialTree && manifest.search && manifest.concepts &&
      index.previousDraft !== undefined && changes.length === 1 && change.content !== undefined && isEditorialDraftPath(change.path) &&
      indexJson([indexedDraft(change.path, index.previousDraft)]) === indexJson([indexedDraft(change.path, change.content)]);
    const stagedOid = stagedTree.then(root => draftDirectoryOid(client, repository, root));
    if (summaryUnchanged && manifest) {
      // The pinned parent has the same dashboard entry, including any
      // collection membership derived from the body. Only the tree binding changes.
      const oid = await stagedOid;
      if (oid && gitOid.test(oid)) {
        return [{ path: manifestPath, content: indexJson({ ...manifest, tree: oid, delta: undefined }) }];
      }
    }
    const changed = new Map<string, string>();
    for (const change of changes) {
      if (change.content !== undefined && isEditorialDraftPath(change.path)) {
        changed.set(change.path.slice(editorialDirectory.length + 1), change.content);
      }
    }
    const removesDraft = changes.some(change => isEditorialDraftPath(change.path) && change.bytes === null);
    const priorIndex = async () => {
      if (!manifest) return undefined;
      const oid = index ? index.editorialTree : await draftDirectoryOid(client, repository, baseTree);
      return {
        manifest,
        // Keep stale shard counts for cleanup, but never reuse stale summaries.
        tree: oid === manifest.tree && !removesDraft ? await draftTree(client, repository, oid) : { oid, files: [] },
        readShards: (pages: number[]) => readShards(repository, head, pages),
      };
    };
    const [oid, previous] = await Promise.all([
      stagedOid,
      priorIndex(),
    ]);
    if (previous && oid !== previous.tree.oid && (removesDraft || previous.tree.oid !== previous.manifest.tree)) {
      const delta = indexDelta(previous.manifest, previous.tree.oid, oid, changes);
      if (delta) return delta;
      // Without a matching base, every draft needs parsing. Leave large
      // rebuilds to the push workflow before downloading the entire tree.
      if (previous.manifest.count > indexWorkLimit.drafts) return [];
    }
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
    const indexChanges = await buildEditorialIndex(tree, files => readDrafts(client, repository, files, changed), previous, indexWorkLimit);
    if (!indexChanges.length && previous && oid !== previous.tree.oid) {
      const delta = indexDelta(previous.manifest, previous.tree.oid, oid, changes);
      if (delta) return delta;
    }
    if (!indexChanges.some(change => change.content === null)) return indexChanges;
    const existing = await indexContent(client, repository, indexDirectory, head);
    const paths = new Set(Array.isArray(existing) ? existing.map(file => file.path) : []);
    return indexChanges.filter(change => change.content !== null || paths.has(change.path));
  }, report);
}
