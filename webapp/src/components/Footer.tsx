import Link from 'next/link'

export default function Footer() {
  return (
    <footer className="w-full py-8 text-center text-sm text-foreground border-t border-foreground/10 bg-background">
      <div className="flex flex-col items-center gap-2 opacity-50">
        <p>© {new Date().getFullYear()} ThaiOML. All rights reserved.</p>
        <nav aria-label="Legal and privacy" className="flex flex-wrap justify-center gap-x-4 gap-y-2">
          <Link href="/terms-of-use" className="hover:text-foreground transition-colors underline">Terms</Link>
          <Link href="/privacy-policy" className="hover:text-foreground transition-colors underline">Privacy</Link>
        </nav>
      </div>
    </footer>
  )
}
