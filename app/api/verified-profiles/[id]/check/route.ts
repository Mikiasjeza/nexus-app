/**
 * POST /api/verified-profiles/{id}/check
 *
 * Reads the profile page and looks for the person's "nexus:<code>". Finding
 * it records the confirmation date; not finding it never removes an earlier
 * confirmation (people tidy their bios once they are confirmed).
 */

import { NextResponse } from 'next/server'
import { prisma } from '@/lib/db'
import { getSessionUserId, isGuestRequest } from '@/lib/auth/session'
import { rateLimit } from '@/lib/utils/rateLimit'
import { checkProfileOwnership, ownershipToken } from '@/lib/integrations/link-evidence'
import {
  profileErrorResponse,
  serializeVerifiedProfile,
  verifiedProfileSelect,
} from '@/lib/verified-profiles'

export const dynamic = 'force-dynamic'
export const maxDuration = 30

export async function POST(_request: Request, { params }: { params: Promise<{ id: string }> }) {
  try {
    if (await isGuestRequest()) {
      return NextResponse.json({ error: 'Create an account to check profiles.' }, { status: 403 })
    }
    const userId = await getSessionUserId()
    if (!userId) return NextResponse.json({ error: 'Not authenticated' }, { status: 401 })

    const rl = rateLimit(`verified-profiles-check:${userId}`, { maxRequests: 10, windowMs: 60_000 })
    if (!rl.allowed) {
      return NextResponse.json(
        { error: 'Too many checks. Try again in a minute.' },
        { status: 429 }
      )
    }

    const { id } = await params
    const profile = await prisma.verifiedProfile.findFirst({
      where: { id, userId },
      select: verifiedProfileSelect,
    })
    if (!profile) return NextResponse.json({ error: 'Profile not found' }, { status: 404 })

    const result = await checkProfileOwnership(profile.url, profile.code)
    const now = new Date()
    const updated = await prisma.verifiedProfile.update({
      where: { id: profile.id },
      data: {
        checkedAt: now,
        ...(result === 'found' && !profile.verifiedAt ? { verifiedAt: now } : {}),
      },
      select: verifiedProfileSelect,
    })

    const token = ownershipToken(profile.code)
    const message =
      result !== 'found' && profile.verifiedAt
        ? 'Still confirmed. You can remove the code from your bio if you like.'
        : result === 'found'
          ? 'Confirmed. Links to this profile now count as your work.'
          : result === 'missing'
            ? `We read the page but couldn't find ${token}. Add it to your bio, save, and check again.`
            : "We couldn't read that page. Make sure it is public, then check again."
    return NextResponse.json({
      result,
      message,
      profile: serializeVerifiedProfile(updated),
    })
  } catch (error) {
    return profileErrorResponse(error, 'Verified profile check error')
  }
}
