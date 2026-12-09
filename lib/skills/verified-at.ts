/**
 * Fills in Skill.verifiedAt for verified skills that have none (decision 12).
 *
 * The block 0 migration backfilled every skill verified before it ran, but
 * skills verified after the migration and before this code shipped got no
 * date. The first time such a skill is read, it takes the date of its last
 * AI check, or its last update when no check is on record (as the migration
 * did), and the date is saved so it is only worked out once.
 */

import { prisma } from '@/lib/db'

type SkillDates = { id: string; verified: boolean; verifiedAt: Date | null; updatedAt: Date }

/** Returns the verified date for each skill that was missing one, after saving it. */
export async function fillMissingVerifiedAt(skills: SkillDates[]): Promise<Map<string, Date>> {
  const filled = new Map<string, Date>()
  const missing = skills.filter((s) => s.verified && !s.verifiedAt)
  if (missing.length === 0) return filled

  const checks = await prisma.aIAnalysis.groupBy({
    by: ['skillId'],
    where: { skillId: { in: missing.map((s) => s.id) } },
    _max: { createdAt: true },
  })
  const lastCheck = new Map(checks.map((c) => [c.skillId, c._max.createdAt]))

  for (const skill of missing) {
    const date = lastCheck.get(skill.id) ?? skill.updatedAt
    filled.set(skill.id, date)
    // Only where it is still empty, so a newer verification is never overwritten.
    // updatedAt is kept as it was: this is a data repair, not an edit.
    await prisma.skill.updateMany({
      where: { id: skill.id, verifiedAt: null },
      data: { verifiedAt: date, updatedAt: skill.updatedAt },
    })
  }
  return filled
}
