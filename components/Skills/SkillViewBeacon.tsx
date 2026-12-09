'use client'

import { useEffect } from 'react'

/**
 * Counts one view of a public skill page. Sent from the browser so link
 * previews and crawlers that only fetch the HTML aren't counted.
 */
export default function SkillViewBeacon({ publicId }: { publicId: string }) {
  useEffect(() => {
    fetch(`/api/v/${encodeURIComponent(publicId)}/view`, {
      method: 'POST',
      credentials: 'same-origin',
      keepalive: true,
    }).catch(() => {})
  }, [publicId])
  return null
}
