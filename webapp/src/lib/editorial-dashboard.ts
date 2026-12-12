import matter from 'gray-matter';
import { EDITORIAL_BATCH_SIZE, type ArticleData, type EditorialBatch } from './editorial';
import { editorialCollection } from './editorial-collection-hubs';
import { canAccessEditorialMetadata, type EditorialActor } from './editorial-access';
import { editorialBranch, getEditorialRepository, githubToken, type Repository } from './github-config';

const editorialDirectory = 'webapp/content/docs/editorial';
const dashboardFields = [
  'title', 'review_status', 'abstract', 'active_author', 'assigned_editor',
  'assigned_student_reviewers', 'assigned_reviewers', 'authors', 'editors',
  'student_reviewers', 'reviewers', 'snomed_id', 'id', 'type', 'specialty', 'tags',
  'parents', 'editorial_division', 'editorial_section',
] as const satisfies readonly (keyof ArticleData)[];

export const gitOid = /^[a-f0-9]{40}$/;

const dashboardTreeQuery = `query($owner:String!,$repo:String!,$ref:String!,$directory:String!){
  repository(owner:$owner,name:$repo){
    visibility
    ref(qualifiedName:$ref){name}
    object(expression:$directory){... on Tree{oid entries{name oid mode type}}}
  }
}`;

interface TreeEntry {
  name: string;
  oid: string;
  mode: number;
  type: string;
}

interface TreeResult {
  visibility: string;
  ref: { name: string } | null;
  object: { oid: string; entries: TreeEntry[] } | null;
}

interface BlobResult {
  text: string | null;
  isTruncated: boolean;
}

async function githubQuery<T>(query: string, repository: Repository, token: string, variables = {}): Promise<T> {
  const response = await fetch('https://api.github.com/graphql', {
    method: 'POST',
    cache: 'no-store',
    headers: {
      Authorization: `Bearer ${token}`,
      'Content-Type': 'application/json',
      'User-Agent': 'ThaiOML Studio',
    },
    body: JSON.stringify({ query, variables: { ...repository, ...variables } }),
  });
  if (!response.ok) throw new Error(`GitHub editorial query failed (${response.status}).`);
  const result = await response.json() as { data?: { repository: T }; errors?: unknown[] };
  if (result.errors?.length || !result.data?.repository) throw new Error('GitHub returned incomplete editorial data.');
  return result.data.repository;
}

export async function loadEditorialBatch(actor: EditorialActor, cursor: EditorialBatch['nextCursor']): Promise<EditorialBatch | null> {
  const repository = getEditorialRepository();
  const token = githubToken();
  const ref = `refs/heads/${editorialBranch}`;
  const { visibility, ref: branch, object: tree } = await githubQuery<TreeResult>(dashboardTreeQuery, repository, token, {
    ref,
    directory: `${ref}:${editorialDirectory}`,
  });
  if (visibility !== 'PRIVATE') throw new Error('The editorial repository must be private.');
  if (!branch) throw new Error('The editorial branch is unavailable.');
  if (cursor && cursor.tree !== tree?.oid) return null;

  const articles: EditorialBatch['articles'] = [];
  const hubs: EditorialBatch['hubs'] = [];
  const entries = tree?.entries;
  if (!tree || !entries) return { articles, hubs, nextCursor: null };

  // Walk Git tree order, looking one valid draft ahead to detect another page.
  const offset = cursor?.offset ?? 0;
  const batch: TreeEntry[] = [];
  let available = 0;
  for (const entry of entries) {
    if (entry.type !== 'blob' || entry.mode !== 0o100644 || !/^[A-Za-z0-9][A-Za-z0-9_-]*\.md$/.test(entry.name) || !gitOid.test(entry.oid)) continue;
    if (available++ < offset) continue;
    if (batch.length === EDITORIAL_BATCH_SIZE) break;
    batch.push(entry);
  }
  if (!batch.length) return { articles, hubs, nextCursor: null };

  const fields = batch.map(({ oid }, index) => `a${index}:object(oid:"${oid}"){... on Blob{text isTruncated}}`).join('\n');
  const blobs = await githubQuery<Record<string, BlobResult | null>>(
    `query($owner:String!,$repo:String!){repository(owner:$owner,name:$repo){${fields}}}`,
    repository, token,
  );
  for (const [index, file] of batch.entries()) {
    const blob = blobs[`a${index}`];
    if (!blob || blob.isTruncated || typeof blob.text !== 'string') throw new Error('GitHub returned incomplete article content.');
    // Give gray-matter just the frontmatter when a draft uses its standard
    // delimiters so it does not turn the entire Markdown body into a Buffer.
    const text = blob.text;
    const closing = /^---\r?\n/.test(text) ? text.indexOf('\n---', 3) : -1;
    const bodyStart = closing < 0 ? text.length : closing + 4;
    const { data, content } = matter(text.slice(0, bodyStart), {});
    if (!canAccessEditorialMetadata(data, actor)) continue;
    const article = { path: `${editorialDirectory}/${file.name}`, data: {} as ArticleData };
    for (const key of dashboardFields) {
      if (Object.hasOwn(data, key)) article.data[key] = data[key];
    }
    if (editorialCollection(article)) {
      const body = content + text.slice(bodyStart).replace(/^\r?\n|^\r/, '');
      hubs.push({ path: article.path, body });
    }
    articles.push(article);
  }

  const nextOffset = offset + batch.length;
  return { articles, hubs, nextCursor: available > nextOffset ? { tree: tree.oid, offset: nextOffset } : null };
}
