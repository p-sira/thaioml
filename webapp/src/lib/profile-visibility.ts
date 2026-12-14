import 'server-only'

import contributionCounts from '../../.source/contributions.json'

export function publishedContributionCount(userId: string): number {
  return (contributionCounts as Record<string, number>)[userId] ?? 0
}

export function isPublicProfile(user: { id: string; privateMetadata: Record<string, unknown> }): boolean {
  return publishedContributionCount(user.id) > 0 || user.privateMetadata.thaiomlProfilePublic === true
}
