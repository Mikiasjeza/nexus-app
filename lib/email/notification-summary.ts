/**
 * Daily email summary of a candidate's new bell notifications (block 9 of the
 * feature plan). Off by default (decision 10): only people who switched on
 * "Daily notification summary" in Settings (`EmailPreference.notificationEmails`)
 * get it, and each email carries a one-click unsubscribe link.
 *
 * Runs from the existing daily cron (no new cron). There is no column for "last
 * summary sent" (no migration, decision 11), so each run covers a fixed window:
 * the 24 hours up to the start of the hour the run starts in. The cron runs at
 * the same hour every day, so the windows follow each other without overlaps or
 * gaps and nothing is listed twice. If the cron runs again in the same hour,
 * nobody gets a second email: sending one refreshes the person's
 * `EmailPreference` row, and rows changed since the window closed are skipped
 * (a switch turned on after the window closed starts with the next window).
 * Notifications already read in the bell are
 * left out, and so are the employer notifications that have their own emails.
 *
 * Without Resend (`RESEND_API_KEY` and `EMAIL_FROM`) nothing is sent and the
 * bell is all there is (decision 7). The email only ever goes to the person the
 * notifications belong to.
 */

import { prisma } from '@/lib/db'
import { emailService } from '@/lib/email/client'
import { getAppUrl } from '@/lib/config/env'
import { newUnsubscribeToken, unsubscribeUrl } from '@/lib/email/preferences'

const HOUR = 3_600_000
const DAY = 24 * HOUR
/** At most this many notifications are listed in one email. */
export const PER_SUMMARY = 20
/** At most this many people get a summary in one cron run. */
export const SUMMARIES_PER_RUN = 200
/** Employer notifications that already have their own emails (blocks 3 and 5). */
export const SUMMARY_EXCLUDED_TYPES = ['pool_alert', 'verified_digest']

export interface SummaryReport {
  sent: number
  /** People with something new whose email could not go out this run. */
  skipped: number
}

/** Both settings are needed: without a sender address nothing is emailed. */
export const summaryEmailConfigured = () =>
  Boolean(process.env.RESEND_API_KEY && process.env.EMAIL_FROM)

/** The 24 hours before the start of the current UTC hour: [start, end). */
export function summaryWindow(now: Date): { start: Date; end: Date } {
  const end = new Date(Math.floor(now.getTime() / HOUR) * HOUR)
  return { start: new Date(end.getTime() - DAY), end }
}

const esc = (s: string) =>
  s.replace(
    /[&<>"']/g,
    (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!
  )

/**
 * Send today's summaries. `deadline` (epoch ms) keeps the cron route inside its
 * time limit: once it passes, the rest are skipped for this run.
 */
export async function sendNotificationSummaries(
  now = new Date(),
  deadline = Number.POSITIVE_INFINITY
): Promise<SummaryReport> {
  if (!summaryEmailConfigured()) return { sent: 0, skipped: 0 }
  const { start, end } = summaryWindow(now)
  const rows = await prisma.notification.findMany({
    where: {
      createdAt: { gte: start, lt: end },
      readAt: null,
      type: { notIn: SUMMARY_EXCLUDED_TYPES },
      user: { emailPreference: { is: { notificationEmails: true, updatedAt: { lt: end } } } },
    },
    orderBy: { createdAt: 'desc' },
    select: { userId: true, title: true, body: true, href: true },
    take: 5000,
  })
  const byUser = new Map<string, typeof rows>()
  for (const row of rows) byUser.set(row.userId, [...(byUser.get(row.userId) ?? []), row])
  if (byUser.size === 0) return { sent: 0, skipped: 0 }

  const userIds = [...byUser.keys()]
  const users = await prisma.user.findMany({
    where: { id: { in: userIds.slice(0, SUMMARIES_PER_RUN) } },
    select: { id: true, email: true, name: true },
  })

  const base = getAppUrl()
  let sent = 0
  let skipped = Math.max(0, userIds.length - SUMMARIES_PER_RUN)
  for (const user of users) {
    if (Date.now() > deadline) {
      skipped += 1
      continue
    }
    const all = byUser.get(user.id) ?? []
    const items = all.slice(0, PER_SUMMARY)
    try {
      const token = await newUnsubscribeToken(user.id)
      const unsub = unsubscribeUrl(base, token, 'notifications')
      const link = (href: string | null) => base + (href?.startsWith('/') ? href : '/dashboard')
      const more = all.length - items.length
      const list = items
        .map(
          (n) =>
            `<li><a href="${esc(link(n.href))}">${esc(n.title)}</a>${n.body ? ` · ${esc(n.body)}` : ''}</li>`
        )
        .join('')
      const count = `${all.length} new ${all.length === 1 ? 'notification' : 'notifications'}`
      await emailService.sendEmail({
        to: user.email,
        subject: `${count} on Nexus`,
        html: `<p>Hi ${esc(user.name.split(' ')[0] || 'there')},</p><p>Here is what happened on Nexus in the last day:</p><ul>${list}</ul>${more > 0 ? `<p>And ${more} more.</p>` : ''}<p><a href="${base}/dashboard">Open Nexus</a></p><p style="color:#777;font-size:12px">You get this because you switched on the daily notification summary in Settings. <a href="${unsub}">Stop these emails</a>.</p>`,
        text: `Here is what happened on Nexus in the last day:\n\n${items.map((n) => `- ${n.title}${n.body ? ` · ${n.body}` : ''}\n  ${link(n.href)}`).join('\n')}${more > 0 ? `\n\nAnd ${more} more.` : ''}\n\nOpen Nexus: ${base}/dashboard\nStop these emails: ${unsub}`,
      })
      sent += 1
    } catch (error) {
      skipped += 1
      console.error(
        'Notification summary email failed:',
        error instanceof Error ? error.message : error
      )
    }
  }
  return { sent, skipped }
}
