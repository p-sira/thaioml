export const CONTRIBUTION_ASSET_DIRECTORY = 'contribution-index';

export interface Contribution {
  url: string;
  title: string;
  roles: string[];
  type?: string;
}

export function contributionFilename(userId: string, page: number) {
  return `u-${encodeURIComponent(userId)}-${page}.json`;
}
