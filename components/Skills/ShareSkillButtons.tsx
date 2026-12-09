'use client'

import { useEffect, useState } from 'react'
import { Link2, Download } from 'lucide-react'
import { ProviderIcon } from '@/components/Auth/SocialSignIn'
import { publicSkillPath, skillLinkedInUrl } from '@/lib/skills/public-links'

type Props = {
  skill: {
    publicId: string
    name: string
    level: string
    verifiedAt?: string | null
    employerViews?: number
  }
  className?: string
}

/**
 * For a verified, public skill: copy its public page link for a resume,
 * download its badge, add it to LinkedIn, and see how many employers looked.
 */
export default function ShareSkillButtons({ skill, className = '' }: Props) {
  // The public address needs the site's origin, which is only known in the browser.
  const [origin, setOrigin] = useState<string | null>(null)
  const [copied, setCopied] = useState(false)
  useEffect(() => setOrigin(window.location.origin), [])
  if (!origin) return null

  const path = publicSkillPath(skill.publicId)
  const url = `${origin}${path}`
  const views = skill.employerViews ?? 0

  const copy = async () => {
    try {
      await navigator.clipboard.writeText(url)
      setCopied(true)
      setTimeout(() => setCopied(false), 2000)
    } catch {
      window.prompt('Copy this link', url)
    }
  }

  return (
    <div className={className}>
      <div className="flex flex-wrap items-center gap-1.5">
        <button type="button" onClick={copy} className="pill gap-1.5">
          <Link2 className="size-3.5" aria-hidden />
          <span aria-live="polite">{copied ? 'Link copied' : 'Copy link for your resume'}</span>
        </button>
        <a href={`${path}/badge.png`} download className="pill gap-1.5">
          <Download className="size-3.5" aria-hidden />
          Download badge
        </a>
        <a
          href={skillLinkedInUrl(skill, origin)}
          target="_blank"
          rel="noopener noreferrer"
          className="pill gap-1.5"
        >
          <ProviderIcon id="linkedin" className="size-3.5" />
          Add to LinkedIn
          <span className="sr-only"> (opens LinkedIn in a new tab)</span>
        </a>
      </div>
      <p className="mt-2 text-xs text-ink-faint">
        {views > 0 ? `${views} ${views === 1 ? 'employer' : 'employers'} viewed this. ` : ''}
        The link works while your passport and this skill are public.
      </p>
    </div>
  )
}
