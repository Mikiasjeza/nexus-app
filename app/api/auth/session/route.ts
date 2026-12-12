import { NextResponse } from 'next/server'
import * as Sentry from '@sentry/nextjs'
import { prisma } from '@/lib/db'
import { getSessionUserId, hasGuestPreviewSession } from '@/lib/auth/session'
import { dbErrorResponse } from '@/lib/db-error'
import { env } from '@/lib/config/env'
import { guestUser } from '@/lib/mock/guest'
import { isAdminAccount } from '@/lib/auth/admin'
import { employerMembership } from '@/lib/employer/company'
import { emailDeliveryConfigured } from '@/lib/auth/email-verification'
import { startEarly } from '@/lib/utils/start-early'

export const dynamic = 'force-dynamic'

export async function GET() {
  try {
    if (env.isGuestMode || (await hasGuestPreviewSession())) {
      return NextResponse.json({ user: guestUser })
    }

    const userId = await getSessionUserId()
    if (!userId) {
      return NextResponse.json({ user: null })
    }

    // Belonging to a company puts the account on the employer side. Looked up
    // alongside the account, and only used once the account is found.
    const employer = startEarly(employerMembership(prisma, userId))
    const user = await prisma.user.findUnique({
      where: { id: userId },
      select: {
        id: true,
        email: true,
        name: true,
        avatar: true,
        bio: true,
        publicProfile: true,
        shareableId: true,
        customSlug: true,
        emailVerified: true,
        onboardingComplete: true,
        discoverableByEmployers: true,
        openToWork: true,
        allowSearchIndexing: true,
        twoFactorEnabledAt: true,
        createdAt: true,
      },
    })
    if (!user) {
      return NextResponse.json({ user: null })
    }
    const membership = await employer

    return NextResponse.json({
      user: {
        id: user.id,
        email: user.email,
        name: user.name,
        avatar: user.avatar ?? undefined,
        bio: user.bio ?? undefined,
        publicProfile: user.publicProfile,
        shareableId: user.shareableId,
        customSlug: user.customSlug ?? undefined,
        emailVerified: user.emailVerified,
        onboardingComplete: user.onboardingComplete,
        discoverableByEmployers: user.discoverableByEmployers,
        openToWork: user.openToWork,
        allowSearchIndexing: user.allowSearchIndexing,
        createdAt: user.createdAt.toISOString(),
        accountType: membership ? 'employer' : 'candidate',
        twoFactorEnabled: Boolean(user.twoFactorEnabledAt),
        needsEmailVerification: !user.emailVerified && emailDeliveryConfigured(),
        ...(membership ? { company: { ...membership.company, role: membership.role } } : {}),
        // Only ever true for the person themselves; shows them the way to /admin.
        ...(isAdminAccount(user) ? { isAdmin: true } : {}),
      },
    })
  } catch (e) {
    console.error('Session error:', e)
    Sentry.logger.error('Session GET failed', {
      route: 'api/auth/session',
      errorMessage: e instanceof Error ? e.message : 'unknown',
    })
    const dbErr = dbErrorResponse(e)
    if (dbErr) return dbErr
    return NextResponse.json({ user: null })
  }
}
