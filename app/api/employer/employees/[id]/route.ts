/**
 * DELETE /api/employer/employees/:id   owners and admins
 *
 * For a pending invite: cancel it (it stops working at once; the row stays).
 * For an accepted invite, or `employee-<id>`: stop following that employee. The
 * company no longer sees their skills; nothing in the person's account changes.
 */

import { NextResponse } from 'next/server'
import { prisma } from '@/lib/db'
import { getSessionUserId, isGuestRequest } from '@/lib/auth/session'
import { canManageTeam, membershipFor } from '@/lib/employer/access'

export const dynamic = 'force-dynamic'

export async function DELETE(_request: Request, { params }: { params: Promise<{ id: string }> }) {
  if (await isGuestRequest()) {
    return NextResponse.json({ error: 'Guest preview is read-only.' }, { status: 403 })
  }
  const userId = await getSessionUserId()
  if (!userId) return NextResponse.json({ error: 'Not authenticated' }, { status: 401 })
  const membership = await membershipFor(userId)
  if (!membership || !canManageTeam(membership.role)) {
    return NextResponse.json({ error: 'Only owners and admins can do that.' }, { status: 403 })
  }
  const companyId = membership.companyId
  const { id } = await params

  if (id.startsWith('employee-')) {
    const removed = await prisma.companyEmployee.deleteMany({
      where: { id: id.slice('employee-'.length), companyId },
    })
    if (removed.count === 0) return NextResponse.json({ error: 'Not found' }, { status: 404 })
    return NextResponse.json({ ok: true, removed: 'employee' })
  }

  const invite = await prisma.employeeInvite.findUnique({
    where: { id },
    select: { companyId: true, acceptedAt: true, expiresAt: true },
  })
  if (!invite || invite.companyId !== companyId) {
    return NextResponse.json({ error: 'Not found' }, { status: 404 })
  }
  if (invite.acceptedAt) {
    await prisma.companyEmployee.deleteMany({ where: { companyId, inviteId: id } })
    return NextResponse.json({ ok: true, removed: 'employee' })
  }
  if (invite.expiresAt > new Date()) {
    await prisma.employeeInvite.update({ where: { id }, data: { expiresAt: new Date() } })
  }
  return NextResponse.json({ ok: true, removed: 'invite' })
}
