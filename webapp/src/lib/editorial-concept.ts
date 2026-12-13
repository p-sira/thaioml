import { EDITORIAL_BATCH_SIZE, editorialConcept } from './editorial';
import { canAccessEditorialMetadata, type EditorialActor } from './editorial-access';
import { editorialDirectory, manifestPath, parseManifest, parseShard } from './editorial-index';
import { editorialBranch, getEditorialRepository, githubToken } from './github-config';
import { blobText, githubQuery, type GitHubTextBlob } from './github-query';
import { conceptId } from './terminology';

const manifestQuery = `query($owner:String!,$repo:String!,$ref:String!,$directory:String!,$manifest:String!){
  repository(owner:$owner,name:$repo){
    visibility
    ref(qualifiedName:$ref){name}
    object(expression:$directory){... on Tree{oid}}
    manifest:object(expression:$manifest){... on Blob{text isTruncated}}
  }
}`;

/** Resolve a concept from the current private index without exposing inaccessible drafts. */
export async function findEditorialConcept(id: string, actor: EditorialActor): Promise<string | undefined> {
  if (conceptId(id) !== id) return undefined;
  const repository = getEditorialRepository();
  const token = githubToken();
  const ref = `refs/heads/${editorialBranch}`;
  const result = await githubQuery<{
    visibility: string; ref: { name: string } | null; object: { oid: string } | null;
    manifest?: GitHubTextBlob | null;
  }>(manifestQuery, repository, token, {
    ref, directory: `${ref}:${editorialDirectory}`, manifest: `${ref}:${manifestPath}`,
  });
  if (result.visibility !== 'PRIVATE' || !result.ref) throw new Error('Private editorial branch unavailable.');
  if (!result.object) return undefined;
  const manifest = parseManifest(blobText(result.manifest), true);
  if (!manifest || manifest.tree !== result.object.oid) throw new Error('Editorial index is being refreshed.');

  // Older manifests remain readable until the next index rebuild. New ones
  // identify candidate shards directly using the actual frontmatter IDs.
  const pages = manifest.shards.flatMap((_, page) =>
    !manifest.concepts || manifest.concepts[page].includes(id) ? [page] : []);
  for (let offset = 0; offset < pages.length; offset += 5) {
    const batch = pages.slice(offset, offset + 5);
    const fields = batch.map(page => `p${page}:object(oid:"${manifest.shards[page]}"){... on Blob{text isTruncated}}`).join('\n');
    const blobs = await githubQuery<Record<string, GitHubTextBlob | null>>(
      `query($owner:String!,$repo:String!){repository(owner:$owner,name:$repo){${fields}}}`, repository, token,
    );
    for (const page of batch) {
      const text = blobText(blobs[`p${page}`]);
      const entries = text === null ? null : parseShard(text, Math.min(EDITORIAL_BATCH_SIZE, manifest.count - page * EDITORIAL_BATCH_SIZE));
      if (!entries) throw new Error('Editorial index is incomplete.');
      const match = entries.find(entry => conceptId(editorialConcept(entry.data)) === id && canAccessEditorialMetadata(entry.data, actor));
      if (match) return match.path;
    }
  }
}
