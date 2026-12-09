/**
 * GET    /api/employments        companies you let see your verified skills (employee invites)
 * DELETE /api/employments?id=…   stop sharing with one of them
 */

import { NextResponse } from 'next/server'
import { prisma } from '@/lib/db'
import { getSessionUserId, isGuestRequest } from '@/lib/auth/session'

export const dynamic = 'force-dynamic'

export async function GET() {
  if (await isGuestRequest()) return NextResponse.json({ companies: [] })
  const userId = await getSessionUserId()
  if (!userId) return NextResponse.json({ error: 'Not authenticated' }, { status: 401 })
  const rows = await prisma.companyEmployee.findMany({
    where: { userId },
    orderBy: { joinedAt: 'desc' },
    select: { id: true, joinedAt: true, company: { select: { name: true } } },
  })
  return NextResponse.json({
    companies: rows.map((r) => ({
      id: r.id,
      name: r.company.name,
      joinedAt: r.joinedAt.toISOString(),
    })),
  })
}

export async function DELETE(request: Request) {
  if (await isGuestRequest()) {
    return NextResponse.json({ error: 'Guest preview is read-only.' }, { status: 403 })
  }
  const userId = await getSessionUserId()
  if (!userId) return NextResponse.json({ error: 'Not authenticated' }, { status: 401 })
  const id = new URL(request.url).searchParams.get('id') ?? ''
  if (!id) return NextResponse.json({ error: 'Missing id' }, { status: 400 })
  const removed = await prisma.companyEmployee.deleteMany({ where: { id, userId } })
  if (removed.count === 0) return NextResponse.json({ error: 'Not found' }, { status: 404 })
  return NextResponse.json({ ok: true })
}
