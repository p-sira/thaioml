'use client';

import Link from 'next/link';
import { usePathname } from 'next/navigation';

export default function NavLinks() {
  const pathname = usePathname();

  // Helper to determine if a path is active
  const isActive = (path: string) => {
    if (path === '/') {
      // the search page is effectively the home of the Next.js app
      return pathname === '/' || pathname?.startsWith('/search');
    }
    if (path === '/contribute') {
      return pathname?.startsWith('/contribute') || pathname === '/studio' || pathname?.startsWith('/studio/');
    }
    return pathname?.startsWith(path);
  };

  const getLinkClass = (path: string) => {
    const base = 'text-sm transition-opacity';
    const active = isActive(path) 
      ? 'text-foreground font-bold !underline underline-offset-4' 
      : 'text-foreground opacity-70 hover:opacity-100 font-normal no-underline';
    return `${base} ${active}`;
  };

  return (
    <div className="col-span-2 row-start-2 flex flex-wrap items-center justify-center gap-x-4 gap-y-2 pb-2 sm:col-span-1 sm:row-start-auto sm:pb-0 lg:gap-x-6">
      <Link href="/search/" prefetch={false} className={getLinkClass('/')}>
        Search
      </Link>
      <Link href="/calculators/" className={getLinkClass('/calculators')}>
        Calculators
      </Link>
      <Link href="/contribute/" className={getLinkClass('/contribute')}>
        Contribute
      </Link>
      <Link href="/about/" className={getLinkClass('/about')}>
        About
      </Link>
    </div>
  );
}
