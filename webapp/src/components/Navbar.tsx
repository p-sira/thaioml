import Link from 'next/link';
import Image from 'next/image';
import NavLinks from './NavLinks';
import AuthButton from './AuthButton';

export default function Navbar() {
  return (
    <nav aria-label="Primary" className="w-full grid grid-cols-[minmax(0,1fr)_auto] sm:grid-cols-[minmax(0,1fr)_auto_minmax(0,1fr)] items-center gap-x-3 gap-y-2 py-2 px-4 sm:px-8 bg-background border-b border-foreground/10">
      {/* Left: Logo & Text */}
      <div className="flex items-center min-w-0">
        <Link href="/" draggable={false} className="flex items-center gap-3 group no-underline select-none">
          <Image src="/logo.svg" loading="eager" fetchPriority="high" decoding="sync" alt="ThaiOML Logo" width={64} height={64} draggable={false} className="theme-logo-invert group-hover:opacity-80 transition-opacity" />
        </Link>
      </div>

      {/* Middle: Navigation Links */}
      <NavLinks />

      {/* Right: Profile / Auth */}
      <div className="flex items-center justify-end min-w-0">
        <AuthButton />
      </div>
    </nav>
  );
}
