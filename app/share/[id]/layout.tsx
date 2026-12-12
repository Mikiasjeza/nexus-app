import type { Metadata } from 'next'
import type { ReactNode } from 'react'
import { prisma } from '@/lib/db'
import { prelaunchEnabled } from '@/lib/prelaunch'
import { personPageRobots } from '@/lib/search-indexing'

type Props = { params: Promise<{ id: string }> }

/** Whether the passport's owner made it public and turned on "Show in search engines". */
async function ownerOptedIn(shareableId: string): Promise<boolean> {
  try {
    const owner = await prisma.user.findUnique({
      where: { shareableId },
      select: { publicProfile: true, allowSearchIndexing: true },
    })
    return owner?.publicProfile === true && owner.allowSearchIndexing === true
  } catch (error) {
    console.error('Passport search setting lookup failed:', error)
    return false
  }
}

/**
 * The passport page renders in the browser, so its search-engine setting comes
 * from here (decision 4, lib/search-indexing.ts). Before launch no passport is
 * listed, so there is nothing to look up; any failure keeps the page unlisted.
 */
export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { id } = await params
  const optedIn = prelaunchEnabled() ? false : await ownerOptedIn(id)
  return { robots: personPageRobots(optedIn) }
}

export default function SharedPassportLayout({ children }: { children: ReactNode }) {
  return children
}
