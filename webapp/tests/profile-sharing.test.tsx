import '@testing-library/jest-dom';
import { render, screen } from '@testing-library/react';
import { clerkClient, currentUser, type User } from '@clerk/nextjs/server';
import UserProfilePage, { generateMetadata } from '@/app/user/[userId]/page';

jest.mock('server-only', () => ({}), { virtual: true });
jest.mock('@clerk/nextjs/server', () => ({ clerkClient: jest.fn(), currentUser: jest.fn() }));
jest.mock('next/navigation', () => ({
  notFound: jest.fn(() => { throw new Error('Not found'); }),
  redirect: jest.fn((path: string) => { throw new Error(`Redirect: ${path}`); }),
}));
jest.mock('@/components/profile/CredentialSettings', () => () => null);
jest.mock('@/app/user/[userId]/ProfileContributions', () => function ProfileContributions() { return <section aria-label="Article contributions" />; });
jest.mock('../.source/contributions.json', () => ({ user_example: 3, user_3NMqHIbhokKmtcHBcH5W7c1jW2N: 7, user_3J5RKNYTZ7pSxKVuSk19c4PDnJs: 7 }));

const route = (userId: string) => ({ params: Promise.resolve({ userId }) });
const props = route('example');
const privateProps = route('reader');
const user = {
  id: 'user_example', firstName: 'Example', lastName: 'Author', username: 'example',
  imageUrl: 'https://img.clerk.com/example', hasImage: true,
  publicMetadata: { roles: ['author'] },
  privateMetadata: {
    thaiomlProfile: { bio: 'Medical student.', affiliations: [], links: [], contactEmails: ['public-contact@example.org'] },
    unrelatedSecret: 'private-data',
  },
  emailAddresses: [{ emailAddress: 'account@example.org' }],
} as unknown as User;

const getUser = jest.fn();
const getUserList = jest.fn();
function mockUser(value: Pick<User, 'id' | 'username' | 'publicMetadata' | 'privateMetadata'>) {
  getUser.mockResolvedValue(value);
  getUserList.mockResolvedValue({ data: [value] });
}

beforeEach(() => {
  jest.clearAllMocks();
  mockUser(user);
  jest.mocked(clerkClient).mockResolvedValue({ users: { getUser, getUserList } } as unknown as Awaited<ReturnType<typeof clerkClient>>);
  jest.mocked(currentUser).mockResolvedValue(null);
});

it('exposes only public preview fields without requiring a viewer session', async () => {
  const metadata = await generateMetadata(props);
  expect(metadata.alternates?.canonical?.toString()).toBe('https://thaioml.org/user/example');
  expect(getUserList).toHaveBeenCalledWith({ username: ['example'], limit: 1 });
  expect(metadata.openGraph).toMatchObject({
    title: 'Example Author | ThaiOML',
    description: 'Contributed to 3 published articles on ThaiOML. Medical student.',
    type: 'profile',
    images: [{ url: new URL('https://img.clerk.com/example') }],
  });
  expect(currentUser).not.toHaveBeenCalled();
  const serialized = JSON.stringify(metadata);
  for (const value of ['account@example.org', 'public-contact@example.org', 'private-data']) {
    expect(serialized).not.toContain(value);
  }
});

it('shows sharing on a profile to anonymous visitors', async () => {
  render(await UserProfilePage(props));
  expect(screen.getByRole('button', { name: 'Share profile' })).toBeInTheDocument();
  expect(screen.getByRole('region', { name: 'Article contributions' })).toBeInTheDocument();
  expect(screen.queryByRole('link', { name: 'Edit profile' })).not.toBeInTheDocument();
});

it('rejects invalid and missing profile identifiers', async () => {
  await expect(generateMetadata({ params: Promise.resolve({ userId: '../private' }) })).rejects.toThrow('Not found');
  expect(getUser).not.toHaveBeenCalled();
  expect(getUserList).not.toHaveBeenCalled();
  getUser.mockRejectedValue({ status: 404 });
  await expect(generateMetadata(route('user_example'))).rejects.toThrow('Not found');
  await expect(generateMetadata(route('unknown'))).rejects.toThrow('Not found');
  getUserList.mockResolvedValue({ data: [] });
  await expect(generateMetadata(props)).rejects.toThrow('Not found');
});

it('redirects persistent IDs and alternate username casing to the current username', async () => {
  await expect(UserProfilePage(route('user_example'))).rejects.toThrow('Redirect: /user/example');
  await expect(generateMetadata(route('user_example'))).rejects.toThrow('Redirect: /user/example');
  expect(getUser).toHaveBeenCalledWith('user_example');
  await expect(generateMetadata(route('EXAMPLE'))).rejects.toThrow('Redirect: /user/example');
  mockUser({ ...user, username: 'renamed' });
  await expect(UserProfilePage(route('user_example'))).rejects.toThrow('Redirect: /user/renamed');
});

it('keeps the persistent route for accounts without an unambiguous username', async () => {
  for (const username of [null, 'user_other']) {
    mockUser({ ...user, username });
    expect((await generateMetadata(route('user_example'))).alternates?.canonical?.toString()).toBe('https://thaioml.org/user/user_example');
  }
});

it.each(['pk_live_example', 'pk_test_example'])('resolves cross-instance contributor links and uses the combined count (%s)', async key => {
  const env = jest.replaceProperty(process, 'env', { ...process.env, NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY: key });
  try {
    const development = 'user_3J5RKNYTZ7pSxKVuSk19c4PDnJs';
    const production = 'user_3NMqHIbhokKmtcHBcH5W7c1jW2N';
    const [current, other] = key.startsWith('pk_live_') ? [production, development] : [development, production];
    mockUser({ ...user, id: current, username: 'psira' });
    for (const id of [current, other]) {
      await expect(UserProfilePage(route(id))).rejects.toThrow('Redirect: /user/psira');
      expect(getUser).toHaveBeenLastCalledWith(current);
    }
    expect((await generateMetadata(route('psira'))).description).toContain('Contributed to 7 published articles');
    getUser.mockRejectedValue({ status: 404 });
    await expect(UserProfilePage(route(other))).rejects.toThrow('Not found');
  } finally {
    env.restore();
  }
});

it('hides an uncredited profile and its metadata from anonymous and other signed-in visitors', async () => {
  mockUser({ ...user, id: 'user_reader', username: 'reader', publicMetadata: {} });
  await expect(UserProfilePage(privateProps)).rejects.toThrow('Not found');
  await expect(generateMetadata(privateProps)).rejects.toThrow('Not found');
  await expect(UserProfilePage(route('user_reader'))).rejects.toThrow('Not found');
  jest.mocked(currentUser).mockResolvedValue(user);
  await expect(UserProfilePage(privateProps)).rejects.toThrow('Not found');
  await expect(generateMetadata(privateProps)).rejects.toThrow('Not found');
});

it('allows the owner to view a private profile without public sharing or personal social metadata', async () => {
  const reader = { ...user, id: 'user_reader', username: 'reader', publicMetadata: {} } as User;
  mockUser(reader);
  jest.mocked(currentUser).mockResolvedValue(reader);
  await expect(UserProfilePage(route('user_reader'))).rejects.toThrow('Redirect: /user/reader');
  render(await UserProfilePage(privateProps));
  expect(screen.getByText(/Private profile\. Only you/)).toBeVisible();
  expect(screen.getByRole('link', { name: 'Edit profile' })).toBeVisible();
  expect(screen.queryByRole('button', { name: 'Share profile' })).not.toBeInTheDocument();
  const metadata = await generateMetadata(privateProps);
  expect(metadata).toEqual({ title: 'Private profile | ThaiOML', robots: { index: false, follow: false } });
  expect(screen.queryByRole('region', { name: 'Article contributions' })).not.toBeInTheDocument();
});

it('preserves public attribution after a credited contributor loses their editorial role', async () => {
  mockUser({ ...user, publicMetadata: {} });
  render(await UserProfilePage(props));
  expect(screen.getByRole('button', { name: 'Share profile' })).toBeVisible();
  expect(screen.queryByRole('region', { name: 'Article contributions' })).not.toBeInTheDocument();
  expect((await generateMetadata(props)).description).not.toContain('Contributed to');
});

it('allows voluntary public visibility and hides contributions for ordinary readers', async () => {
  mockUser({ ...user, id: 'user_reader', username: 'reader', publicMetadata: {}, privateMetadata: { ...user.privateMetadata, thaiomlProfilePublic: true } });
  render(await UserProfilePage(privateProps));
  expect(screen.getByRole('button', { name: 'Share profile' })).toBeVisible();
  expect(screen.queryByRole('region', { name: 'Article contributions' })).not.toBeInTheDocument();
  expect((await generateMetadata(privateProps)).openGraph?.title).toBe('Example Author | ThaiOML');
  mockUser({ ...user, id: 'user_reader', username: 'reader', privateMetadata: { thaiomlProfilePublic: false } });
  await expect(generateMetadata(privateProps)).rejects.toThrow('Not found');
  mockUser({ ...user, id: 'user_reader', username: 'reader', privateMetadata: { thaiomlProfilePublic: 'true' } });
  await expect(generateMetadata(privateProps)).rejects.toThrow('Not found');
});
