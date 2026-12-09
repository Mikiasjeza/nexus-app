/**
 * Skill verifications last 12 months from Skill.verifiedAt (decision 9).
 *
 * This is the one place that decides whether a verification still counts
 * ("live"). The passport, employer search and the public skill page all ask
 * it, so an expired skill stops counting everywhere at the same moment, even
 * before the daily cron (lib/skills/expiry-job.ts) has flipped it to
 * unverified. Pure: safe in the browser.
 */

import { SKILL_VERIFICATION_MONTHS, skillValidUntil } from './public-links'

export { SKILL_VERIFICATION_MONTHS }

/** Reminder goes out this many days before a verification ends. */
export const EXPIRY_REMINDER_DAYS = 30

const DAY_MS = 24 * 60 * 60 * 1000

type VerifiedDates = { verified: boolean; verifiedAt?: Date | string | null }

/** When the verification stops counting, or null when there is no verified date. */
export function verificationExpiresAt(verifiedAt: Date | string | null | undefined): Date | null {
  const until = skillValidUntil(verifiedAt)
  return until ? new Date(until) : null
}

/**
 * Whether a skill's verification still counts. A verified skill with no date
 * yet (decision 12) counts until a date is filled in.
 */
export function isVerificationLive(skill: VerifiedDates, now: Date = new Date()): boolean {
  if (!skill.verified) return false
  const expiresAt = verificationExpiresAt(skill.verifiedAt)
  return !expiresAt || expiresAt.getTime() > now.getTime()
}

/** The same skill with `verified` reflecting whether it still counts. */
export function withLiveVerification<T extends VerifiedDates>(skill: T, now: Date = new Date()): T {
  const live = isVerificationLive(skill, now)
  return live === skill.verified ? skill : { ...skill, verified: live }
}

/** The earliest verified date that still counts at `now` (now minus 12 months). */
export function liveVerifiedSince(now: Date = new Date()): Date {
  const since = new Date(now)
  since.setUTCMonth(since.getUTCMonth() - SKILL_VERIFICATION_MONTHS)
  return since
}

/** Database condition for skills whose verification still counts. */
export function liveVerifiedWhere(now: Date = new Date()) {
  return {
    verified: true,
    OR: [{ verifiedAt: null }, { verifiedAt: { gt: liveVerifiedSince(now) } }],
  }
}

/** Whole days until the verification ends (0 on the day, negative after). */
export function daysUntilExpiry(
  verifiedAt: Date | string | null | undefined,
  now: Date = new Date()
): number | null {
  const expiresAt = verificationExpiresAt(verifiedAt)
  if (!expiresAt) return null
  return Math.ceil((expiresAt.getTime() - now.getTime()) / DAY_MS)
}

/**
 * Whether the "ends in 30 days" reminder is due: the verification is live,
 * ends within 30 days, and no reminder has gone out since it was last
 * verified (re-verifying starts a new 12 months and a new reminder).
 */
export function isReminderDue(
  skill: VerifiedDates & { reminderSentAt?: Date | string | null },
  now: Date = new Date()
): boolean {
  if (!isVerificationLive(skill, now) || !skill.verifiedAt) return false
  const days = daysUntilExpiry(skill.verifiedAt, now)
  if (days === null || days > EXPIRY_REMINDER_DAYS) return false
  if (!skill.reminderSentAt) return true
  return new Date(skill.reminderSentAt).getTime() < new Date(skill.verifiedAt).getTime()
}
