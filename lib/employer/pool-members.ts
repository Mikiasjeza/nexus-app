/**
 * Talent-pool members and the team's notes about them (block 3 of the feature plan).
 *
 * Who is in a pool is still `TalentPool.candidateIds` (the array stays until the
 * owner approves dropping it, decision 3). Each member also has a
 * `TalentPoolCandidate` row with the note, who saved them and when. Both are
 * written together on every add and remove. Between the block 0 migration and
 * this code going live, the old code only wrote the array, so reading a pool
 * copies any member that has no row yet into the table (decision 12).
 */

import { prisma } from '@/lib/db'

export const NOTE_MAX_LENGTH = 2000

type PoolRef = { id: string; candidateIds: string[] }

export type PoolMemberRow = {
  userId: string
  note: string | null
  addedBy: string | null
  createdAt: Date
  updatedAt: Date
}

/**
 * The rows for everyone in the pool, in the pool's order. Members still missing
 * a row (saved by the old code) get one, without a note or `addedBy`.
 */
export async function poolMemberRows(pool: PoolRef): Promise<PoolMemberRow[]> {
  const select = { userId: true, note: true, addedBy: true, createdAt: true, updatedAt: true }
  let rows = await prisma.talentPoolCandidate.findMany({
    where: { poolId: pool.id, userId: { in: pool.candidateIds } },
    select,
  })
  const have = new Set(rows.map((r) => r.userId))
  const missing = pool.candidateIds.filter((id) => !have.has(id))
  if (missing.length > 0) {
    // Skip ids of people who no longer exist (the row would break its foreign key).
    const existing = await prisma.user.findMany({
      where: { id: { in: missing } },
      select: { id: true },
    })
    if (existing.length > 0) {
      await prisma.talentPoolCandidate.createMany({
        data: existing.map((u) => ({ poolId: pool.id, userId: u.id })),
        skipDuplicates: true,
      })
      rows = await prisma.talentPoolCandidate.findMany({
        where: { poolId: pool.id, userId: { in: pool.candidateIds } },
        select,
      })
    }
  }
  const order = new Map(pool.candidateIds.map((id, i) => [id, i]))
  return rows.sort((a, b) => (order.get(a.userId) ?? 0) - (order.get(b.userId) ?? 0))
}

/** Save someone to a pool: the array and the row, together. */
export async function addPoolMember(pool: PoolRef, userId: string, addedBy: string) {
  const candidateIds = pool.candidateIds.includes(userId)
    ? pool.candidateIds
    : [...pool.candidateIds, userId]
  return prisma.$transaction(async (tx) => {
    const updated = await tx.talentPool.update({
      where: { id: pool.id },
      data: { candidateIds },
    })
    await tx.talentPoolCandidate.upsert({
      where: { poolId_userId: { poolId: pool.id, userId } },
      create: { poolId: pool.id, userId, addedBy },
      update: {},
    })
    return updated
  })
}

/** Take someone out of a pool: the array and the row (with its note), together. */
export async function removePoolMember(pool: PoolRef, userId: string) {
  return prisma.$transaction(async (tx) => {
    const updated = await tx.talentPool.update({
      where: { id: pool.id },
      data: { candidateIds: pool.candidateIds.filter((id) => id !== userId) },
    })
    await tx.talentPoolCandidate.deleteMany({ where: { poolId: pool.id, userId } })
    return updated
  })
}

/** Normalize a note from the editor: trimmed, empty means no note. */
export function cleanNote(note: string | null): string | null {
  const trimmed = (note ?? '').trim()
  return trimmed ? trimmed.slice(0, NOTE_MAX_LENGTH) : null
}

/** Set or clear the team's note about a member. The member must be in the pool. */
export async function setPoolMemberNote(pool: PoolRef, userId: string, note: string | null) {
  return prisma.talentPoolCandidate.upsert({
    where: { poolId_userId: { poolId: pool.id, userId } },
    create: { poolId: pool.id, userId, note: cleanNote(note) },
    update: { note: cleanNote(note) },
    select: { userId: true, note: true, updatedAt: true },
  })
}
