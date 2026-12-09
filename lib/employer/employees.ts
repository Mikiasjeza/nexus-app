/**
 * Employee invites (block 4 of the feature plan): a company invites the people
 * who already work there to verify their skills on Nexus. Accepting is consent
 * to show that company the person's verified skills. It does not make them a
 * team member and costs no seat.
 *
 * What the company sees still follows rule 5 of docs/PRIVACY_AUDIT.md: skills
 * and names only while the person's passport is public and visible to
 * employers. Otherwise the company sees that the invite was accepted, nothing more.
 */

import { prisma } from '@/lib/db'
import { PLAN_INFO } from '@/lib/plans'
import { companyPlan } from '@/lib/billing/company'

/** How long an employee invite link works. */
export const EMPLOYEE_INVITE_DAYS = 14

/** Most addresses in one invite request, and most suggested skills per invite. */
export const MAX_EMAILS_PER_REQUEST = 20
export const MAX_SUGGESTED_SKILLS = 10

export type InviteStatus = 'pending' | 'accepted' | 'expired'

export function inviteStatus(
  invite: { acceptedAt: Date | null; expiresAt: Date },
  now: Date = new Date()
): InviteStatus {
  if (invite.acceptedAt) return 'accepted'
  return invite.expiresAt > now ? 'pending' : 'expired'
}

/** Rule 5: employers may see someone only with a public, discoverable passport. */
export function employerMaySee(user: {
  publicProfile: boolean
  discoverableByEmployers: boolean
}): boolean {
  return user.publicProfile && user.discoverableByEmployers
}

/** Split pasted text (commas, semicolons, spaces or new lines) into unique, lower-cased entries. */
export function splitList(value: string | string[] | undefined): string[] {
  const parts = Array.isArray(value) ? value : (value ?? '').split(/[\s,;]+/)
  const seen = new Set<string>()
  const out: string[] = []
  for (const part of parts) {
    const v = String(part).trim().toLowerCase()
    if (v && !seen.has(v)) {
      seen.add(v)
      out.push(v)
    }
  }
  return out
}

/** Suggested skills: trimmed, at most 60 characters, no duplicates (ignoring case). */
export function cleanSkills(value: string | string[] | undefined): string[] {
  const parts = Array.isArray(value) ? value : (value ?? '').split(/[,;\n]+/)
  const seen = new Set<string>()
  const out: string[] = []
  for (const part of parts) {
    const v = String(part).trim().replace(/\s+/g, ' ').slice(0, 60)
    const key = v.toLowerCase()
    if (v && !seen.has(key)) {
      seen.add(key)
      out.push(v)
    }
  }
  return out.slice(0, MAX_SUGGESTED_SKILLS)
}

export type SkillLike = { name: string; verified: boolean }

export type SuggestedSkillProgress = {
  name: string
  state: 'verified' | 'added' | 'missing'
}

/**
 * Progress on the skills the company suggested, from the person's public,
 * published skills only. Names match ignoring case and surrounding spaces.
 */
export function suggestedProgress(
  suggested: string[],
  skills: SkillLike[]
): SuggestedSkillProgress[] {
  const byName = new Map<string, SkillLike>()
  for (const skill of skills) {
    const key = skill.name.trim().toLowerCase()
    const seen = byName.get(key)
    if (!seen || (!seen.verified && skill.verified)) byName.set(key, skill)
  }
  return suggested.map((name) => {
    const skill = byName.get(name.trim().toLowerCase())
    return { name, state: !skill ? 'missing' : skill.verified ? 'verified' : 'added' }
  })
}

/** Pending invites at once for this company's plan; null when there is room. */
export async function employeeInviteBlock(
  companyId: string,
  adding: number
): Promise<string | null> {
  const plan = await companyPlan(companyId)
  const limit = PLAN_INFO[plan].limits.employeeInvites
  if (limit < 0) return null
  const pending = await prisma.employeeInvite.count({
    where: { companyId, acceptedAt: null, expiresAt: { gt: new Date() } },
  })
  if (pending + adding <= limit) return null
  const room = Math.max(0, limit - pending)
  return `The ${PLAN_INFO[plan].name} plan allows ${limit} employee invites waiting for an answer at once. ${
    room === 0 ? 'Wait for answers or cancel some first.' : `You can send ${room} more right now.`
  }`
}
