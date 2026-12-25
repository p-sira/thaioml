import Link from 'next/link';
import { articles } from '@/lib/library-catalog';

export const dynamic = 'force-static';
export const metadata = { title: 'Calculators | ThaiOML' };

export default function CalculatorsPage() {
  const calculators = articles.filter(article => article.data.content_type === 'calculator');
  return <section className="mx-auto w-full max-w-3xl flex-1 px-6 py-12">
    <h1 className="mb-6 text-3xl font-bold">Calculators</h1>
    {calculators.length ? <ul className="divide-y divide-border">
      {calculators.map(({ url, data }) => <li key={url}>
        <Link href={url} prefetch={false} className="group block py-4">
          <span className="text-lg font-semibold underline-offset-4 group-hover:underline">{data.title}</span>
          {data.abstract && <p className="mt-1 text-foreground-muted">{data.abstract}</p>}
        </Link>
      </li>)}
    </ul> : <p className="text-foreground-muted">No calculators have been published yet.</p>}
    <Link href="/guidelines/author-guideline#calculators" className="mt-6 inline-block text-sm underline underline-offset-4">
      How to write a calculator
    </Link>
  </section>;
}
