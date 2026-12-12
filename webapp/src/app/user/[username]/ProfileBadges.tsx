'use client'

import { useEffect, useRef } from 'react'
import { PenLine, Settings, Stethoscope, type LucideIcon } from 'lucide-react'
import tippy from 'tippy.js'
import 'tippy.js/dist/tippy.css'
import type { ProfileCredentials } from '@/lib/user-profile'
import { editorTitles } from '@/lib/editorial-access'

function Badge({ label, description, icon: Icon, medical = false }: {
  label: string; description?: string; icon: LucideIcon; medical?: boolean
}) {
  const ref = useRef<HTMLSpanElement>(null)
  useEffect(() => {
    if (!ref.current) return
    const tooltip = tippy(ref.current, {
      content: description ? `${label}. ${description}` : label, theme: 'profile-badge', placement: 'top',
      trigger: 'mouseenter focus', touch: true, maxWidth: 280,
      aria: { content: 'describedby', expanded: false },
      appendTo: () => document.body, interactive: true,
      delay: [150, 100], duration: [0, 0],
    })
    const dismiss = (event: KeyboardEvent) => { if (event.key === 'Escape') tooltip.hide() }
    document.addEventListener('keydown', dismiss)
    return () => { document.removeEventListener('keydown', dismiss); tooltip.destroy() }
  }, [description, label])
  return <span ref={ref} role="img" aria-label={label} tabIndex={0}
    className={`inline-flex size-8 items-center justify-center rounded-md border border-border bg-surface focus-visible:outline-2 focus-visible:outline-accent focus-visible:outline-offset-2 ${medical ? 'text-accent' : 'text-foreground'}`}>
    <Icon size={17} aria-hidden="true" />
  </span>
}

export default function ProfileBadges({ credentials, isAdmin, roles = [] }: { credentials: ProfileCredentials; isAdmin: boolean; roles?: string[] }) {
  const editorialBadges = editorTitles.filter(([role]) => roles.includes(role))
  if (!credentials.verifiedMD && !isAdmin && !editorialBadges.length) return null
  return <div className="mt-4">
    <div className="flex flex-wrap gap-1.5" aria-label="Verified credentials and roles">
      {credentials.specialties.length > 0
        ? <Badge medical icon={Stethoscope} label="Board-certified specialist" description={`ThaiOML has verified this member's medical degree and board certification in ${credentials.specialties.join('; ')}.`} />
        : credentials.verifiedMD && <Badge medical icon={Stethoscope} label="Verified MD" description="ThaiOML has verified this member's medical degree." />}
      {isAdmin && <Badge icon={Settings} label="ThaiOML admin" />}
      {editorialBadges.map(([role, label]) => <Badge key={role} icon={PenLine} label={label} />)}
    </div>
    {credentials.specialties.length > 0 && <p className="mt-2.5 text-sm leading-relaxed text-foreground wrap-break-word"><span className="text-foreground-muted">Verified specialties:</span> {credentials.specialties.join(' · ')}</p>}
  </div>
}
