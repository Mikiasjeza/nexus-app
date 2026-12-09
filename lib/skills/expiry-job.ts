/**
 * Daily verification expiry (decision 9), run from the existing daily cron
 * (/api/cron/billing-check): no new Vercel cron.
 *
 * 1. Verified skills with no verified date get one (decision 12).
 * 2. Skills whose verification ends within 30 days get one reminder.
 * 3. Skills past 12 months become unverified, with a history entry, and
 *    the person is told on the day.
 * Reminders go to the bell, and by email when Resend is configured
 * (decision 7) and the address is confirmed. Each step is batched so a run
 * stays well under the 60-second limit; anything left waits for tomorrow.
 */

import { prisma } from '@/lib/db'
import { notify } from '@/lib/notifications'
import { emailService } from '@/lib/email/client'
import { emailDeliveryConfigured } from '@/lib/auth/email-verification'
import { getAppUrl } from '@/lib/config/env'
import { escapeHtml } from '@/lib/utils/sanitize'
import { fillMissingVerifiedAt } from './verified-at'
import {
  EXPIRY_REMINDER_DAYS,
  daysUntilExpiry,
  isReminderDue,
  liveVerifiedSince,
  verificationExpiresAt,
} from './expiry'

const BATCH = 200

export type ExpiryRunResult = { datesFilled: number; reminded: number; expired: number }

type SkillOwner = {
  id: string
  name: string
  verifiedAt: Date | null
  user: { id: string; email: string; name: string; emailVerified: boolean }
}

function formatDay(date: Date): string {
  return date.toLocaleDateString('en-US', {
    year: 'numeric',
    month: 'long',
    day: 'numeric',
    timeZone: 'UTC',
  })
}

/** The email for both reminders. Skill and person names are escaped: people choose them. */
export function expiryEmail(input: {
  personName: string
  skillName: string
  expiresAt: Date
  expired: boolean
  url: string
}): { subject: string; html: string; text: string } {
  const day = formatDay(input.expiresAt)
  const subject = input.expired
    ? `Your ${input.skillName} verification has ended`
    : `Your ${input.skillName} verification ends on ${day}`
  const line = input.expired
    ? `Your verification for ${input.skillName} was 12 months old on ${day}, so it no longer shows as verified. Add recent evidence to verify it again.`
    : `Your verification for ${input.skillName} ends on ${day}, 12 months after it was verified. Add recent evidence before then to keep the verified badge for another 12 months.`
  const greeting = input.personName ? `Hi ${input.personName},` : 'Hi,'
  const html = `
<!DOCTYPE html>
<html>
<head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1.0"><title>${escapeHtml(subject)}</title></head>
<body style="margin:0;padding:0;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,sans-serif;background:#f5f5f5;">
  <div style="max-width:600px;margin:40px auto;padding:40px;background:#fff;border-radius:8px;">
    <p style="margin:0 0 16px;font-size:16px;color:#444;line-height:1.6;">${escapeHtml(greeting)}</p>
    <p style="margin:0 0 24px;font-size:16px;color:#444;line-height:1.6;">${escapeHtml(line)}</p>
    <a href="${input.url}" style="display:inline-block;padding:12px 24px;background:#111;color:#fff;text-decoration:none;border-radius:6px;font-weight:600;">Verify again</a>
  </div>
</body>
</html>
`
  const text = [greeting, '', line, '', `Verify again: ${input.url}`].join('\n')
  return { subject, html, text }
}

async function tell(skill: SkillOwner, expiresAt: Date, expired: boolean): Promise<void> {
  const href = '/verification'
  await notify([skill.user.id], {
    type: 'skill_expiry',
    title: expired
      ? `${skill.name} is no longer verified`
      : `${skill.name} verification ends in ${Math.max(0, daysUntilExpiry(skill.verifiedAt) ?? EXPIRY_REMINDER_DAYS)} days`,
    body: expired
      ? 'Verifications last 12 months. Add recent evidence to verify it again.'
      : `It ends on ${formatDay(expiresAt)}. Add recent evidence to keep it verified.`,
    href,
  })
  if (!emailDeliveryConfigured() || !skill.user.emailVerified) return
  const email = expiryEmail({
    personName: skill.user.name,
    skillName: skill.name,
    expiresAt,
    expired,
    url: `${getAppUrl().replace(/\/$/, '')}${href}`,
  })
  try {
    await emailService.sendEmail({ to: skill.user.email, ...email })
  } catch (error) {
    // The bell notification already went out; email is best effort.
    console.error('Expiry email failed:', error)
  }
}

const ownerSelect = {
  id: true,
  name: true,
  verifiedAt: true,
  reminderSentAt: true,
  verified: true,
  updatedAt: true,
  user: { select: { id: true, email: true, name: true, emailVerified: true } },
} as const

export async function runSkillExpiry(now: Date = new Date()): Promise<ExpiryRunResult> {
  // 1. Dates for verified skills that have none.
  const undated = await prisma.skill.findMany({
    where: { verified: true, verifiedAt: null },
    select: { id: true, verified: true, verifiedAt: true, updatedAt: true },
    take: BATCH,
  })
  const datesFilled = (await fillMissingVerifiedAt(undated)).size

  const since = liveVerifiedSince(now)

  // 2. "Ends in 30 days" reminders.
  const reminderUntil = new Date(now)
  reminderUntil.setUTCDate(reminderUntil.getUTCDate() + EXPIRY_REMINDER_DAYS)
  reminderUntil.setUTCMonth(reminderUntil.getUTCMonth() - 12)
  const soon = await prisma.skill.findMany({
    where: { verified: true, verifiedAt: { gt: since, lte: reminderUntil } },
    select: ownerSelect,
    orderBy: { verifiedAt: 'asc' },
    take: BATCH,
  })
  let reminded = 0
  for (const skill of soon) {
    if (!isReminderDue(skill, now)) continue
    const expiresAt = verificationExpiresAt(skill.verifiedAt)
    if (!expiresAt) continue
    // Claim the reminder first, so two overlapping runs never send it twice.
    const claimed = await prisma.skill.updateMany({
      where: {
        id: skill.id,
        verified: true,
        verifiedAt: skill.verifiedAt,
        reminderSentAt: skill.reminderSentAt,
      },
      // updatedAt is kept: a reminder is not an edit to the skill.
      data: { reminderSentAt: now, updatedAt: skill.updatedAt },
    })
    if (claimed.count === 0) continue
    await tell(skill, expiresAt, false)
    reminded += 1
  }

  // 3. Past 12 months: no longer verified.
  const due = await prisma.skill.findMany({
    where: { verified: true, verifiedAt: { lte: since } },
    select: ownerSelect,
    orderBy: { verifiedAt: 'asc' },
    take: BATCH,
  })
  let expired = 0
  for (const skill of due) {
    const expiresAt = verificationExpiresAt(skill.verifiedAt)
    if (!expiresAt) continue
    const changed = await prisma.$transaction(async (tx) => {
      // Only if nothing re-verified it since we looked.
      const flipped = await tx.skill.updateMany({
        where: { id: skill.id, verified: true, verifiedAt: skill.verifiedAt },
        data: { verified: false, reminderSentAt: now },
      })
      if (flipped.count === 0) return false
      await tx.skillHistory.create({
        data: {
          skillId: skill.id,
          userId: skill.user.id,
          changes: [
            { field: 'verified', oldValue: true, newValue: false, reason: 'expired_12_months' },
          ],
        },
      })
      await tx.activity.create({
        data: {
          userId: skill.user.id,
          type: 'skill_updated',
          skillId: skill.id,
          skillName: skill.name,
          message: `${skill.name} verification ended after 12 months`,
        },
      })
      return true
    })
    if (!changed) continue
    await tell(skill, expiresAt, true)
    expired += 1
  }

  return { datesFilled, reminded, expired }
}
