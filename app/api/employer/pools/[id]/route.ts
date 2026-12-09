/**
 * GET /api/employer/pools/[id] - Get pool with candidates
 * PATCH /api/employer/pools/[id] - Update pool (add/remove candidates)
 * DELETE /api/employer/pools/[id] - Delete pool
 * Notes on one candidate: ./candidates/[userId]/route.ts
 */

import { NextResponse } from 'next/server'
import { z } from 'zod'
import { prisma } from '@/lib/db'
import { notify } from '@/lib/notifications'
import { guestPoolDetail, GUEST_READ_ONLY } from '@/lib/mock/employer'
import { getSessionUserId, isGuestRequest } from '@/lib/auth/session'
import { companyCan } from '@/lib/billing/entitlements'
import { canManageHiring } from '@/lib/employer/roles'
import { addPoolMember, poolMemberRows, removePoolMember } from '@/lib/employer/pool-members'

export const dynamic = 'force-dynamic'

/** Same double opt-in the talent search uses (api/employer/talent). */
const EMPLOYER_VISIBLE = { publicProfile: true, discoverableByEmployers: true } as const

export async function GET(_request: Request, { params }: { params: Promise<{ id: string }> }) {
  try {
    if (await isGuestRequest()) {
      const pool = guestPoolDetail((await params).id)
      return pool
        ? NextResponse.json(pool)
        : NextResponse.json({ error: 'Pool not found' }, { status: 404 })
    }
    const userId = await getSessionUserId()
    if (!userId) {
      return NextResponse.json({ error: 'Not authenticated' }, { status: 401 })
    }

    const membership = await prisma.companyMember.findFirst({
      where: { userId },
    })
    if (!membership) {
      return NextResponse.json({ error: 'Employer access required' }, { status: 403 })
    }

    const { id } = await params
    const pool = await prisma.talentPool.findFirst({
      where: {
        id,
        companyId: membership.companyId,
      },
    })
    if (!pool) {
      return NextResponse.json({ error: 'Pool not found' }, { status: 404 })
    }

    // Re-check consent on every read: a candidate who has since hidden their
    // profile or opted out of employer search must disappear from shortlists.
    const [people, rows, notes] = await Promise.all([
      prisma.user.findMany({
        where: { id: { in: pool.candidateIds }, ...EMPLOYER_VISIBLE },
        select: {
          id: true,
          name: true,
          avatar: true,
          shareableId: true,
          openToWork: true,
          skills: {
            where: { visibility: 'public', status: 'published' },
            select: { name: true, level: true, verified: true, category: true },
          },
        },
      }),
      poolMemberRows(pool),
      companyCan(membership.companyId, 'talent_notes'),
    ])
    const byId = new Map(people.map((p) => [p.id, p]))
    const candidates = rows
      .filter((r) => byId.has(r.userId))
      .map((r) => ({
        ...byId.get(r.userId)!,
        note: notes.allowed ? r.note : null,
        addedAt: r.createdAt.toISOString(),
      }))

    return NextResponse.json({
      id: pool.id,
      name: pool.name,
      candidateIds: candidates.map((c) => c.id),
      candidates,
      notesAllowed: notes.allowed,
      canEditNotes: notes.allowed && canManageHiring(membership.role),
      createdAt: pool.createdAt.toISOString(),
    })
  } catch (e) {
    console.error('Pool get error:', e)
    return NextResponse.json({ error: 'Failed to load pool' }, { status: 500 })
  }
}

const patchSchema = z.object({
  name: z.string().min(1).max(100).optional(),
  addCandidateId: z.string().optional(),
  removeCandidateId: z.string().optional(),
})

export async function PATCH(request: Request, { params }: { params: Promise<{ id: string }> }) {
  try {
    if (await isGuestRequest()) {
      return NextResponse.json(GUEST_READ_ONLY, { status: 403 })
    }
    const userId = await getSessionUserId()
    if (!userId) {
      return NextResponse.json({ error: 'Not authenticated' }, { status: 401 })
    }

    const membership = await prisma.companyMember.findFirst({
      where: { userId },
    })
    if (!membership) {
      return NextResponse.json({ error: 'Employer access required' }, { status: 403 })
    }

    const { id } = await params
    const pool = await prisma.talentPool.findFirst({
      where: {
        id,
        companyId: membership.companyId,
      },
    })
    if (!pool) {
      return NextResponse.json({ error: 'Pool not found' }, { status: 404 })
    }

    const body = await request.json().catch(() => ({}))
    const parsed = patchSchema.safeParse(body)
    if (!parsed.success) {
      return NextResponse.json({ error: 'Invalid request' }, { status: 400 })
    }

    let current = { id: pool.id, candidateIds: pool.candidateIds }
    if (parsed.data.addCandidateId && !current.candidateIds.includes(parsed.data.addCandidateId)) {
      // Only people who opted in to employer search can be shortlisted.
      const candidate = await prisma.user.findFirst({
        where: { id: parsed.data.addCandidateId, ...EMPLOYER_VISIBLE },
        select: { id: true },
      })
      if (!candidate) {
        return NextResponse.json({ error: 'Candidate not found' }, { status: 404 })
      }
      current = await addPoolMember(current, candidate.id, userId)
      const company = await prisma.company.findUnique({
        where: { id: membership.companyId },
        select: { name: true, slug: true },
      })
      if (company) {
        await notify([candidate.id], {
          type: 'saved',
          title: `${company.name} saved you to a shortlist`,
          body: 'Keep adding verified skills: it helps companies decide.',
          href: `/company/${company.slug}`,
        })
      }
    }
    if (
      parsed.data.removeCandidateId &&
      current.candidateIds.includes(parsed.data.removeCandidateId)
    ) {
      current = await removePoolMember(current, parsed.data.removeCandidateId)
    }

    const updated = parsed.data.name
      ? await prisma.talentPool.update({ where: { id }, data: { name: parsed.data.name } })
      : { ...pool, ...current }

    return NextResponse.json({
      id: updated.id,
      name: updated.name,
      candidateCount: updated.candidateIds.length,
    })
  } catch (e) {
    console.error('Pool update error:', e)
    return NextResponse.json({ error: 'Failed to update pool' }, { status: 500 })
  }
}

export async function DELETE(_request: Request, { params }: { params: Promise<{ id: string }> }) {
  try {
    if (await isGuestRequest()) {
      return NextResponse.json(GUEST_READ_ONLY, { status: 403 })
    }
    const userId = await getSessionUserId()
    if (!userId) {
      return NextResponse.json({ error: 'Not authenticated' }, { status: 401 })
    }

    const membership = await prisma.companyMember.findFirst({
      where: { userId },
    })
    if (!membership) {
      return NextResponse.json({ error: 'Employer access required' }, { status: 403 })
    }

    const { id } = await params
    await prisma.talentPool.deleteMany({
      where: {
        id,
        companyId: membership.companyId,
      },
    })

    return NextResponse.json({ success: true })
  } catch (e) {
    console.error('Pool delete error:', e)
    return NextResponse.json({ error: 'Failed to delete pool' }, { status: 500 })
  }
}
