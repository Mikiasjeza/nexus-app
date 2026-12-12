/**
 * Search engines and people's own pages (feature plan decision 4, decided
 * 12 December 2026; docs/PRIVACY_AUDIT.md, rule 6).
 *
 * A person's public passport (/share/{id}) and verified-skill pages (/v/{id})
 * may be listed by search engines only when that person turned on "Show in
 * search engines" in Settings → Visibility, and never while pre-launch mode is
 * on. Who can open the pages with a link is decided elsewhere and is unchanged.
 */

import type { Metadata } from 'next'
import { prelaunchEnabled } from '@/lib/prelaunch'

/** Whether search engines may list a person's public pages. */
export function personPagesListable(optedIn: boolean): boolean {
  return optedIn === true && !prelaunchEnabled()
}

/** The robots setting for a person's public page. */
export function personPageRobots(optedIn: boolean): Metadata['robots'] {
  return personPagesListable(optedIn)
    ? { index: true, follow: true }
    : { index: false, follow: false }
}
