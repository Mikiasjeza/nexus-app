/**
 * Pure helpers for public skill pages (/v/{publicId}), safe in the browser.
 */

import { linkedInAddToProfileUrl } from '@/lib/linkedin'
import { LEVEL_LABELS } from '@/lib/utils/constants'

/** Skill verifications last 12 months from the verified date (decision 9). */
export const SKILL_VERIFICATION_MONTHS = 12

/** Public ids are 12 lowercase hex characters (set by the database). */
const PUBLIC_ID = /^[0-9a-f]{12}$/

export function isPublicSkillId(id: string): boolean {
  return PUBLIC_ID.test(id)
}

/** The path of a skill's public page. */
export function publicSkillPath(publicId: string): string {
  return `/v/${publicId}`
}

/** The level as people read it ("Advanced"). */
export function levelLabel(level: string): string {
  return LEVEL_LABELS[level as keyof typeof LEVEL_LABELS] ?? level
}

/** The verified date plus 12 months, as an ISO string. */
export function skillValidUntil(verifiedAt: Date | string | null | undefined): string | null {
  if (!verifiedAt) return null
  const date = new Date(verifiedAt)
  if (Number.isNaN(date.getTime())) return null
  date.setUTCMonth(date.getUTCMonth() + SKILL_VERIFICATION_MONTHS)
  return date.toISOString()
}

/** What the LinkedIn certification is called: the skill and its level. */
export function skillCredentialName(skillName: string, level: string): string {
  return `${skillName} (${levelLabel(level)})`
}

/**
 * LinkedIn's "Add license or certification" form, filled in for a verified
 * skill: issuer Nexus, issued in the verified month, expiring 12 months later.
 */
export function skillLinkedInUrl(
  skill: { publicId: string; name: string; level: string; verifiedAt?: string | null },
  origin: string
): string {
  const issuedAt = skill.verifiedAt ?? new Date().toISOString()
  return linkedInAddToProfileUrl({
    name: skillCredentialName(skill.name, skill.level),
    id: skill.publicId,
    issuedAt,
    expiresAt: skillValidUntil(issuedAt),
    url: `${origin.replace(/\/$/, '')}${publicSkillPath(skill.publicId)}`,
  })
}
