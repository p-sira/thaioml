import Link from 'next/link';

export default function ChatPage() {
  return (
    <main className="mx-auto max-w-3xl px-4 py-16">
      <h1 className="text-3xl font-bold">Ask the Library</h1>
      <p className="mt-4">Ask the Library is temporarily unavailable.</p>
      <Link href="/search" className="mt-4 inline-block text-accent underline">Search the library</Link>
    </main>
  );
}
