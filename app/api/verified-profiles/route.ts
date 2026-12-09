/**
 * GET  /api/verified-profiles  The signed-in person's design, data and writing profiles.
 * POST /api/verified-profiles  Add one: { url }. Returns the code to paste into its bio.
 *
 * Ownership proof for plan block 7. A profile counts as confirmed only after
 * POST /api/verified-profiles/{id}/check finds the code on the page.
 */

import { NextRequest, NextResponse } from 'next/server'
import { prisma } from '@/lib/db'
import { getSessionUserId, isGuestRequest } from '@/lib/auth/session'
import { rateLimit } from '@/lib/utils/rateLimit'
import {
  detectPlatform,
  newOwnershipCode,
  normalizeProfileUrl,
} from '@/lib/integrations/link-evidence'
import {
  MAX_VERIFIED_PROFILES as MAX_PROFILES,
  profileErrorResponse,
  serializeVerifiedProfile as serializeProfile,
  verifiedProfileSelect as select,
} from '@/lib/verified-profiles'

export const dynamic = 'force-dynamic'

export async function GET() {
  try {
    if (await isGuestRequest()) return NextResponse.json({ profiles: [] })
    const userId = await getSessionUserId()
    if (!userId) return NextResponse.json({ error: 'Not authenticated' }, { status: 401 })

    const profiles = await prisma.verifiedProfile.findMany({
      where: { userId },
      orderBy: { createdAt: 'asc' },
      select,
    })
    return NextResponse.json({ profiles: profiles.map(serializeProfile) })
  } catch (error) {
    return profileErrorResponse(error, 'Verified profiles list error')
  }
}

export async function POST(request: NextRequest) {
  try {
    if (await isGuestRequest()) {
      return NextResponse.json({ error: 'Create an account to add profiles.' }, { status: 403 })
    }
    const userId = await getSessionUserId()
    if (!userId) return NextResponse.json({ error: 'Not authenticated' }, { status: 401 })

    const rl = rateLimit(`verified-profiles:${userId}`, { maxRequests: 10, windowMs: 60_000 })
    if (!rl.allowed) {
      return NextResponse.json({ error: 'Too many requests. Try again later.' }, { status: 429 })
    }

    const body = (await request.json().catch(() => null)) as { url?: unknown } | null
    const raw = typeof body?.url === 'string' ? body.url.slice(0, 500) : ''
    const url = raw ? normalizeProfileUrl(raw) : null
    const platform = url ? detectPlatform(url) : null
    if (!url || !platform) {
      return NextResponse.json(
        {
          error:
            'Use the public link to your profile, for example https://dribbble.com/yourname, https://medium.com/@yourname or your own website.',
        },
        { status: 400 }
      )
    }

    const existing = await prisma.verifiedProfile.findMany({
      where: { userId },
      select: { url: true },
    })
    if (existing.some((p) => p.url === url)) {
      return NextResponse.json({ error: 'You have already added this profile.' }, { status: 409 })
    }
    if (existing.length >= MAX_PROFILES) {
      return NextResponse.json(
        { error: `You can add up to ${MAX_PROFILES} profiles.` },
        { status: 400 }
      )
    }

    const profile = await prisma.verifiedProfile.create({
      data: { userId, platform, url, code: newOwnershipCode() },
      select,
    })
    return NextResponse.json({ profile: serializeProfile(profile) }, { status: 201 })
  } catch (error) {
    return profileErrorResponse(error, 'Verified profile create error')
  }
}
