import Link from 'next/link'
import { buttonStyles } from '@/components/ui/Button'

export default function AccessRestricted() {
  return (
    <div className="min-h-screen flex flex-col">
      {/* Main Content */}
      <main className="flex-1 flex flex-col items-center justify-center p-6 bg-surface">
        <div className="max-w-md w-full bg-background p-8 rounded-2xl shadow-sm border border-border text-center">
          <h2 className="text-2xl font-bold text-foreground-strong mb-4">Access Restricted</h2>
          <p className="text-foreground mb-6">
            You don&apos;t have permission to access ThaiOML Studio. To contribute as an author, reviewer, or editor, please request permission.
          </p>
          <div className="bg-surface p-4 rounded-lg border border-border mb-8 inline-block w-full">
            <p className="text-sm text-foreground-muted mb-1">Send an email to:</p>
            <a href="mailto:info@thaioml.org" className="text-foreground-strong font-bold hover:underline text-lg">info@thaioml.org</a>
          </div>
          <Link href="/" className={buttonStyles({ className: 'rounded-full px-6 py-3' })}>
            Return Home
          </Link>
        </div>
      </main>
    </div>
  )
}
