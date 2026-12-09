/**
 * Views of public skill pages (/v/{publicId}). Same rule as passport views:
 * no IP address or visitor identity is stored, only the skill, the viewing
 * company when the viewer is signed in as an employer, and the date. The
 * candidate gets at most one bell notification per company per day.
 */

import { prisma } from '@/lib/db'
import { notifyOnce } from '@/lib/notifications'
import { isPublicSkillId, publicSkillWhere } from './public-page'

const DAY_MS = 24 * 60 * 60 * 1000

export type RecordViewResult = 'recorded' | 'own' | 'not_found'

export async function recordSkillLinkView(
  publicId: string,
  viewerId: string | null
): Promise<RecordViewResult> {
  const id = publicId.trim().toLowerCase()
  if (!isPublicSkillId(id)) return 'not_found'
  const skill = await prisma.skill.findFirst({
    where: publicSkillWhere(id),
    select: { id: true, name: true, userId: true },
  })
  if (!skill) return 'not_found'
  if (viewerId && viewerId === skill.userId) return 'own'

  const viewer = viewerId
    ? await prisma.companyMember.findFirst({
        where: { userId: viewerId },
        select: { companyId: true, company: { select: { name: true, slug: true } } },
      })
    : null

  await prisma.skillLinkView.create({
    data: { skillId: skill.id, companyId: viewer?.companyId ?? null },
  })

  if (viewer) {
    await notifyOnce(
      skill.userId,
      {
        type: 'skill_view',
        title: `${viewer.company.name} viewed your verified ${skill.name} page`,
        href: `/company/${viewer.company.slug}`,
      },
      DAY_MS
    )
  }
  return 'recorded'
}

/**
 * How many different employers have viewed each of these skills' pages.
 * Skills nobody from a company has viewed are left out of the map.
 */
export async function employerViewCounts(skillIds: string[]): Promise<Map<string, number>> {
  const counts = new Map<string, number>()
  if (skillIds.length === 0) return counts
  const rows = await prisma.skillLinkView.groupBy({
    by: ['skillId', 'companyId'],
    where: { skillId: { in: skillIds }, companyId: { not: null } },
  })
  for (const row of rows) counts.set(row.skillId, (counts.get(row.skillId) ?? 0) + 1)
  return counts
}
