/**
 * GET /api/email/preferences   which optional emails you get
 * PUT /api/email/preferences   { notificationEmails: boolean } turns the daily
 *                              notification summary on or off (block 9)
 * Signed in only. The one-click unsubscribe link in each email turns the same
 * switch off without signing in (/api/email/unsubscribe).
 */

import { NextResponse } from 'next/server'
import { getSessionUserId, isGuestRequest } from '@/lib/auth/session'
import { getEmailPreferences, setEmailPreference } from '@/lib/email/preferences'

export const dynamic = 'force-dynamic'

export async function GET() {
  if (await isGuestRequest()) return NextResponse.json({ notificationEmails: false })
  const userId = await getSessionUserId()
  if (!userId) return NextResponse.json({ error: 'Not authenticated' }, { status: 401 })
  const prefs = await getEmailPreferences(userId)
  return NextResponse.json({ notificationEmails: prefs.notifications })
}

export async function PUT(request: Request) {
  if (await isGuestRequest()) {
    return NextResponse.json({ error: 'Guest preview is read-only.' }, { status: 403 })
  }
  const userId = await getSessionUserId()
  if (!userId) return NextResponse.json({ error: 'Not authenticated' }, { status: 401 })
  const body = (await request.json().catch(() => null)) as { notificationEmails?: unknown } | null
  if (typeof body?.notificationEmails !== 'boolean') {
    return NextResponse.json({ error: 'notificationEmails must be true or false' }, { status: 400 })
  }
  await setEmailPreference(userId, 'notifications', body.notificationEmails)
  return NextResponse.json({ notificationEmails: body.notificationEmails })
}
