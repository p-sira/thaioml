/** Verified cross-instance identities for public attribution only. Never use for authorization. */
const contributorAccounts = [
  // psira: development and production Clerk instances issue different IDs.
  { development: 'user_3J5RKNYTZ7pSxKVuSk19c4PDnJs', production: 'user_3NMqHIbhokKmtcHBcH5W7c1jW2N' },
];

export function publicContributorId(userId: string): string {
  const key = process.env.NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY;
  const instance = key?.startsWith('pk_live_') ? 'production' : key?.startsWith('pk_test_') ? 'development' : undefined;
  const account = contributorAccounts.find(({ development, production }) => userId === development || userId === production);
  return instance && account ? account[instance] : userId;
}
