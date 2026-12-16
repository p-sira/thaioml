import type { Repository } from './github-config';

export function upstreamStatus(error: unknown) {
  return error && typeof error === 'object' && 'status' in error && typeof error.status === 'number'
    ? error.status : undefined;
}

export function isRateLimited(error: unknown) {
  const status = upstreamStatus(error);
  if (status === 429) return true;
  if (status !== 403 || !error || typeof error !== 'object' || !('response' in error)) return false;
  const headers = (error.response as { headers?: Record<string, string | undefined> } | undefined)?.headers;
  return headers?.['x-ratelimit-remaining'] === '0' || Boolean(headers?.['retry-after']) ||
    (error instanceof Error && /\bsecondary rate limit\b/i.test(error.message));
}

export async function githubQuery<T>(query: string, repository: Repository, token: string, variables = {},
  optionalFields: readonly string[] = [],
): Promise<T> {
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
  if (!response.ok) throw Object.assign(new Error('GitHub editorial query failed.'), {
    status: response.status, response: { headers: Object.fromEntries(response.headers) },
  });
  const result = await response.json() as { data?: { repository: T }; errors?: { type?: string; path?: string[] }[] };
  if (result.errors?.some(error => error.type === 'RATE_LIMITED')) {
    throw Object.assign(new Error('GitHub editorial query was rate limited.'), { status: 429 });
  }
  const incomplete = result.errors?.some(error => error.type !== 'NOT_FOUND' || !error.path || !optionalFields.includes(error.path.join('.')));
  if (incomplete || !result.data?.repository) throw new Error('GitHub returned incomplete editorial data.');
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
