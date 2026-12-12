export const publicRepository = { owner: 'p-sira', repo: 'thaioml' };
export const editorialBranch = 'editorial';
export type Repository = typeof publicRepository;

export function githubToken() {
  const token = process.env.THAIOML_BOT_GITHUB_TOKEN || process.env.THAIOML_BOT;
  if (!token) throw new Error('Neither THAIOML_BOT_GITHUB_TOKEN nor THAIOML_BOT token is set');
  return token;
}

export function getEditorialRepository(): Repository {
  const configured = process.env.THAIOML_EDITORIAL_REPOSITORY?.trim();
  const match = configured?.match(/^([A-Za-z0-9-]+)\/([A-Za-z0-9_.-]+)$/);
  if (!match || configured?.toLowerCase() === `${publicRepository.owner}/${publicRepository.repo}`.toLowerCase()) {
    throw new Error('Configure a separate private editorial repository.');
  }
  return { owner: match[1], repo: match[2] };
}
