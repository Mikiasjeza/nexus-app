/**
 * PATCH /api/employer/pools/[id]/candidates/[userId] - Set or clear the team's
 *   note about someone in the pool. Body: { note: string | null }.
 * DELETE /api/employer/pools/[id]/candidates/[userId] - Take them out of the pool.
 *
 * Notes are private to the company's team: candidates never see them. Owners,
 * admins and recruiters can write them; viewers only read (lib/employer/roles.ts).
 * Notes go through the one employer-feature gate (companyCan, decision 1).
 */

import { NextResponse } from 'next/server'
import { z } from 'zod'
import { prisma } from '@/lib/db'
import { GUEST_READ_ONLY } from '@/lib/mock/employer'
import { getSessionUserId, isGuestRequest } from '@/lib/auth/session'
import { companyCan, upgradeRequiredBody } from '@/lib/billing/entitlements'
import { canManageHiring } from '@/lib/employer/roles'
import { NOTE_MAX_LENGTH, removePoolMember, setPoolMemberNote } from '@/lib/employer/pool-members'

export const dynamic = 'force-dynamic'

type Params = { params: Promise<{ id: string; userId: string }> }

/** The signed-in team member and the pool, when they may change it. */
async function loadPool(params: Params['params']) {
  if (await isGuestRequest()) {
    return { error: NextResponse.json(GUEST_READ_ONLY, { status: 403 }) }
  }
  const userId = await getSessionUserId()
  if (!userId) {
    return { error: NextResponse.json({ error: 'Not authenticated' }, { status: 401 }) }
  }
  const membership = await prisma.companyMember.findFirst({ where: { userId } })
  if (!membership) {
    return { error: NextResponse.json({ error: 'Employer access required' }, { status: 403 }) }
  }
  const { id, userId: candidateId } = await params
  const pool = await prisma.talentPool.findFirst({
    where: { id, companyId: membership.companyId },
    select: { id: true, candidateIds: true },
  })
  if (!pool || !pool.candidateIds.includes(candidateId)) {
    return { error: NextResponse.json({ error: 'Not found in this pool' }, { status: 404 }) }
  }
  return { membership, pool, candidateId }
}

const noteSchema = z.object({
  note: z
    .string()
    .max(NOTE_MAX_LENGTH, `Notes can be up to ${NOTE_MAX_LENGTH} characters.`)
    .nullable(),
})

export async function PATCH(request: Request, { params }: Params) {
  try {
    const loaded = await loadPool(params)
    if ('error' in loaded) return loaded.error
    const { membership, pool, candidateId } = loaded
    if (!canManageHiring(membership.role)) {
      return NextResponse.json(
        { error: 'Viewers can read notes but not change them.' },
        { status: 403 }
      )
    }
    const gate = await companyCan(membership.companyId, 'talent_notes')
    if (!gate.allowed) {
      return NextResponse.json(upgradeRequiredBody(gate), { status: 403 })
    }

    const body = await request.json().catch(() => ({}))
    const parsed = noteSchema.safeParse(body)
    if (!parsed.success) {
      const msg = parsed.error.errors[0]?.message ?? 'Invalid request'
      return NextResponse.json({ error: msg }, { status: 400 })
    }

    const row = await setPoolMemberNote(pool, candidateId, parsed.data.note)
    return NextResponse.json({
      userId: row.userId,
      note: row.note,
      updatedAt: row.updatedAt.toISOString(),
    })
  } catch (e) {
    console.error('Pool note error:', e)
    return NextResponse.json({ error: 'Failed to save the note' }, { status: 500 })
  }
}

export async function DELETE(_request: Request, { params }: Params) {
  try {
    const loaded = await loadPool(params)
    if ('error' in loaded) return loaded.error
    const updated = await removePoolMember(loaded.pool, loaded.candidateId)
    return NextResponse.json({ id: updated.id, candidateCount: updated.candidateIds.length })
  } catch (e) {
    console.error('Pool remove error:', e)
    return NextResponse.json({ error: 'Failed to remove' }, { status: 500 })
  }
}
