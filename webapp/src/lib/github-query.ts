import type { Repository } from './github-config';

export async function githubQuery<T>(query: string, repository: Repository, token: string, variables = {}): Promise<T> {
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

export interface GitHubTextBlob {
  oid?: string;
  text: string | null;
  isTruncated: boolean;
}

export function blobText(blob: GitHubTextBlob | null | undefined) {
  return blob && !blob.isTruncated && typeof blob.text === 'string' ? blob.text : null;
}
