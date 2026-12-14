import '@testing-library/jest-dom';
import { render, screen } from '@testing-library/react';
import { clerkClient, currentUser, type User } from '@clerk/nextjs/server';
import UserProfilePage, { generateMetadata } from '@/app/user/[userId]/page';

jest.mock('server-only', () => ({}), { virtual: true });
jest.mock('@clerk/nextjs/server', () => ({ clerkClient: jest.fn(), currentUser: jest.fn() }));
jest.mock('next/navigation', () => ({ notFound: jest.fn(() => { throw new Error('Not found'); }) }));
jest.mock('@/components/profile/CredentialSettings', () => () => null);
jest.mock('@/app/user/[userId]/ProfileContributions', () => function ProfileContributions() { return <section aria-label="Article contributions" />; });
jest.mock('../.source/contributions.json', () => ({ user_example: 3 }));

const props = { params: Promise.resolve({ userId: 'user_example' }) };
const privateProps = { params: Promise.resolve({ userId: 'user_reader' }) };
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

beforeEach(() => {
  jest.clearAllMocks();
  getUser.mockResolvedValue(user);
  jest.mocked(clerkClient).mockResolvedValue({ users: { getUser } } as unknown as Awaited<ReturnType<typeof clerkClient>>);
  jest.mocked(currentUser).mockResolvedValue(null);
});

it('exposes only public preview fields without requiring a viewer session', async () => {
  const metadata = await generateMetadata(props);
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
  getUser.mockRejectedValue({ status: 404 });
  await expect(generateMetadata(props)).rejects.toThrow('Not found');
});

it('hides an uncredited profile and its metadata from anonymous and other signed-in visitors', async () => {
  getUser.mockResolvedValue({ ...user, id: 'user_reader', publicMetadata: {} });
  await expect(UserProfilePage(privateProps)).rejects.toThrow('Not found');
  await expect(generateMetadata(privateProps)).rejects.toThrow('Not found');
  jest.mocked(currentUser).mockResolvedValue(user);
  await expect(UserProfilePage(privateProps)).rejects.toThrow('Not found');
  await expect(generateMetadata(privateProps)).rejects.toThrow('Not found');
});

it('allows the owner to view a private profile without public sharing or personal social metadata', async () => {
  const reader = { ...user, id: 'user_reader', publicMetadata: {} } as User;
  getUser.mockResolvedValue(reader);
  jest.mocked(currentUser).mockResolvedValue(reader);
  render(await UserProfilePage(privateProps));
  expect(screen.getByText(/Private profile\. Only you/)).toBeVisible();
  expect(screen.getByRole('link', { name: 'Edit profile' })).toBeVisible();
  expect(screen.queryByRole('button', { name: 'Share profile' })).not.toBeInTheDocument();
  const metadata = await generateMetadata(privateProps);
  expect(metadata).toEqual({ title: 'Private profile | ThaiOML', robots: { index: false, follow: false } });
  expect(screen.queryByRole('region', { name: 'Article contributions' })).not.toBeInTheDocument();
});

it('preserves public attribution after a credited contributor loses their editorial role', async () => {
  getUser.mockResolvedValue({ ...user, publicMetadata: {} });
  render(await UserProfilePage(props));
  expect(screen.getByRole('button', { name: 'Share profile' })).toBeVisible();
  expect(screen.queryByRole('region', { name: 'Article contributions' })).not.toBeInTheDocument();
  expect((await generateMetadata(props)).description).not.toContain('Contributed to');
});

it('allows voluntary public visibility and hides contributions for ordinary readers', async () => {
  getUser.mockResolvedValue({ ...user, id: 'user_reader', publicMetadata: {}, privateMetadata: { ...user.privateMetadata, thaiomlProfilePublic: true } });
  render(await UserProfilePage(privateProps));
  expect(screen.getByRole('button', { name: 'Share profile' })).toBeVisible();
  expect(screen.queryByRole('region', { name: 'Article contributions' })).not.toBeInTheDocument();
  expect((await generateMetadata(privateProps)).openGraph?.title).toBe('Example Author | ThaiOML');
  getUser.mockResolvedValue({ ...user, id: 'user_reader', privateMetadata: { thaiomlProfilePublic: false } });
  await expect(generateMetadata(privateProps)).rejects.toThrow('Not found');
  getUser.mockResolvedValue({ ...user, id: 'user_reader', privateMetadata: { thaiomlProfilePublic: 'true' } });
  await expect(generateMetadata(privateProps)).rejects.toThrow('Not found');
});
