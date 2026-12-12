'use client'

import { useEffect, useRef } from 'react'
import { BadgeCheck, GraduationCap, ShieldCheck } from 'lucide-react'
import tippy from 'tippy.js'
import 'tippy.js/dist/tippy.css'
import type { ProfileCredentials } from '@/lib/user-profile'

function Badge({ label, description, icon: Icon, medical = false }: {
  label: string; description: string; icon: typeof BadgeCheck; medical?: boolean
}) {
  const ref = useRef<HTMLSpanElement>(null)
  useEffect(() => {
    if (!ref.current) return
    const tooltip = tippy(ref.current, {
      content: description, theme: 'profile-badge', placement: 'top',
      trigger: 'mouseenter focus', touch: true, maxWidth: 280,
      aria: { content: 'describedby', expanded: false },
      appendTo: () => document.body, interactive: true,
      delay: [150, 100], duration: [0, 0],
    })
    const dismiss = (event: KeyboardEvent) => { if (event.key === 'Escape') tooltip.hide() }
    document.addEventListener('keydown', dismiss)
    return () => { document.removeEventListener('keydown', dismiss); tooltip.destroy() }
  }, [description])
  return <span ref={ref} tabIndex={0} className={`inline-flex max-w-full items-center gap-1.5 rounded-md border border-border bg-surface px-2 py-1 text-xs font-medium focus-visible:outline-2 focus-visible:outline-accent focus-visible:outline-offset-2 ${medical ? 'text-accent' : 'text-foreground'}`}>
    <Icon size={15} className="shrink-0" aria-hidden="true" />{label}
  </span>
}

export default function ProfileBadges({ credentials, isAdmin }: { credentials: ProfileCredentials; isAdmin: boolean }) {
  if (!credentials.verifiedMD && !isAdmin) return null
  return <div className="mt-4">
    <div className="flex flex-wrap gap-1.5" aria-label="Verified credentials and roles">
      {credentials.specialties.length > 0
        ? <Badge medical icon={GraduationCap} label="Board-certified specialist" description={`ThaiOML has verified this member's medical degree and board certification in: ${credentials.specialties.join('; ')}.`} />
        : credentials.verifiedMD && <Badge medical icon={BadgeCheck} label="Verified MD" description="ThaiOML has verified this member's medical degree." />}
      {isAdmin && <Badge icon={ShieldCheck} label="ThaiOML admin" description="This member holds an administrator role at ThaiOML." />}
    </div>
    {credentials.specialties.length > 0 && <p className="mt-2.5 text-sm leading-relaxed text-foreground wrap-break-word"><span className="text-foreground-muted">Verified specialties:</span> {credentials.specialties.join(' · ')}</p>}
  </div>
}
