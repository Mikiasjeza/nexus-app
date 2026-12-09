/**
 * DELETE /api/verified-profiles/{id}  Remove one of the signed-in person's own profiles.
 */

import { NextResponse } from 'next/server'
import { prisma } from '@/lib/db'
import { getSessionUserId, isGuestRequest } from '@/lib/auth/session'
import { profileErrorResponse } from '@/lib/verified-profiles'

export const dynamic = 'force-dynamic'

export async function DELETE(_request: Request, { params }: { params: Promise<{ id: string }> }) {
  try {
    if (await isGuestRequest()) {
      return NextResponse.json({ error: 'Create an account to manage profiles.' }, { status: 403 })
    }
    const userId = await getSessionUserId()
    if (!userId) return NextResponse.json({ error: 'Not authenticated' }, { status: 401 })

    const { id } = await params
    const { count } = await prisma.verifiedProfile.deleteMany({ where: { id, userId } })
    if (count === 0) return NextResponse.json({ error: 'Profile not found' }, { status: 404 })
    return NextResponse.json({ ok: true })
  } catch (error) {
    return profileErrorResponse(error, 'Verified profile delete error')
  }
}
