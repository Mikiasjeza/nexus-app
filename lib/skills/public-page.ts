/**
 * Public verified-skill pages, /v/{publicId} (block 1 of the feature plan).
 *
 * A page exists only when all of these hold (decision 4):
 *  - the person's passport is public (User.publicProfile)
 *  - the skill is public and published
 *  - the skill is verified, within the last 12 months
 * Anything else answers "not found", so a private skill can't be probed.
 * The page shows the person's name, the skill, its level and dates. Evidence
 * and the AI's reasoning are never part of this public view.
 */

import { prisma } from '@/lib/db'
import { isPublicSkillId, levelLabel, skillValidUntil } from './public-links'
import { fillMissingVerifiedAt } from './verified-at'
import { liveVerifiedWhere } from './expiry'

export * from './public-links'

export type PublicSkill = {
  publicId: string
  skillName: string
  level: string
  levelLabel: string
  /** ISO date the skill was last verified, or null for old rows with no date. */
  verifiedAt: string | null
  /** ISO date the verification stops counting, or null when there is no verified date. */
  validUntil: string | null
  holder: {
    name: string
    shareableId: string | null
    /** "Show in search engines" (lib/search-indexing.ts): sets the page's robots tag, never shown. */
    allowSearchIndexing: boolean
  }
}

/** The database conditions for a skill that may have a public page. */
export function publicSkillWhere(publicId: string, now: Date = new Date()) {
  return {
    publicId,
    // Verified, and verified within the last 12 months (lib/skills/expiry.ts).
    ...liveVerifiedWhere(now),
    visibility: 'public',
    status: 'published',
    user: { publicProfile: true },
  }
}

/** Load the public view of a skill page, or null when there is no such page. */
export async function loadPublicSkill(publicId: string): Promise<PublicSkill | null> {
  const id = publicId.trim().toLowerCase()
  if (!isPublicSkillId(id)) return null
  const skill = await prisma.skill.findFirst({
    where: publicSkillWhere(id),
    select: {
      id: true,
      publicId: true,
      name: true,
      level: true,
      verified: true,
      verifiedAt: true,
      updatedAt: true,
      user: { select: { name: true, shareableId: true, allowSearchIndexing: true } },
    },
  })
  if (!skill) return null
  let verifiedAt = skill.verifiedAt
  if (!verifiedAt) {
    // Verified between the block 0 migration and this code (decision 12).
    verifiedAt = await fillMissingVerifiedAt([skill])
      .then((filled) => filled.get(skill.id) ?? null)
      .catch((error) => {
        console.error('Verified date fill failed:', error)
        return null
      })
  }
  return {
    publicId: skill.publicId,
    skillName: skill.name,
    level: skill.level,
    levelLabel: levelLabel(skill.level),
    verifiedAt: verifiedAt?.toISOString() ?? null,
    validUntil: skillValidUntil(verifiedAt),
    holder: {
      name: skill.user.name,
      shareableId: skill.user.shareableId,
      allowSearchIndexing: skill.user.allowSearchIndexing === true,
    },
  }
}
