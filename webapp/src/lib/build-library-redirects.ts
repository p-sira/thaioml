import { execFileSync } from 'node:child_process';
import { defaultLibraryRedirects, libraryRedirectsPath, parseLibraryRedirects } from './library-redirects';

/** Read only the validated registry from the pinned private content repository. */
export function buildLibraryRedirects(repository = process.env.THAIOML_CONTENT_REPOSITORY_DIR) {
  if (!repository) return defaultLibraryRedirects;
  const git = (...args: string[]) => execFileSync('git', args, { cwd: repository, encoding: 'utf8', maxBuffer: 1024 * 1024 });
  const entry = git('ls-tree', 'HEAD', '--', libraryRedirectsPath).trim();
  if (!entry) return defaultLibraryRedirects;
  const blob = /^100644 blob ([a-f0-9]{40})\tredirects\.json$/.exec(entry)?.[1];
  if (!blob) throw new Error('The library redirect registry must be a regular Git file.');
  return parseLibraryRedirects(JSON.parse(git('cat-file', 'blob', blob)));
}
