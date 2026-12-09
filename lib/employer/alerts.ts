/**
 * Saved-candidate alerts (block 3 of the feature plan). When someone saved to a
 * company's talent pool verifies a skill or switches on "open to work", every
 * member of that company's team gets a bell notification. Owners and admins
 * also get one email a day listing them, from the existing daily cron, with a
 * one-click unsubscribe link (decisions 7 and 8).
 *
 * Alerts go out only while the person is visible to employers (public profile
 * and discoverable, docs/PRIVACY_AUDIT.md rule 5). Nothing here ever throws: a
 * missed alert must not break the verification or the settings save behind it.
 */

import { prisma } from '@/lib/db'
import { companyCan } from '@/lib/billing/entitlements'
import { notify } from '@/lib/notifications'
import { emailService } from '@/lib/email/client'
import { emailDeliveryConfigured } from '@/lib/auth/email-verification'
import { getAppUrl } from '@/lib/config/env'
import { newUnsubscribeToken, unsubscribeUrl } from '@/lib/email/preferences'

const DAY = 86_400_000
/** "Open to work" alerts about the same person go out at most once a week per team member. */
const OPEN_TO_WORK_WINDOW = 7 * DAY
/** At most this many alerts are listed in one email. */
const PER_EMAIL = 20

export type CandidateAlert =
  | { kind: 'skill_verified'; skillName: string }
  | { kind: 'open_to_work' }

export function alertTitle(name: string, alert: CandidateAlert): string {
  return alert.kind === 'skill_verified'
    ? `${name} verified ${alert.skillName}`
    : `${name} is now open to work`
}

/**
 * Tell every team that saved this person. Returns how many people were notified.
 */
export async function alertSavedCandidate(userId: string, alert: CandidateAlert): Promise<number> {
  try {
    const person = await prisma.user.findFirst({
      where: { id: userId, publicProfile: true, discoverableByEmployers: true },
      select: { name: true },
    })
    if (!person) return 0

    const pools = await prisma.talentPool.findMany({
      where: { candidateIds: { has: userId } },
      select: { id: true, name: true, companyId: true },
      orderBy: { createdAt: 'asc' },
    })
    // One alert per company, linking to the first of its pools the person is in.
    const firstPool = new Map<string, { id: string; name: string }>()
    for (const pool of pools) {
      if (!firstPool.has(pool.companyId)) firstPool.set(pool.companyId, pool)
    }

    const title = alertTitle(person.name, alert)
    let notified = 0
    for (const [companyId, pool] of firstPool) {
      if (!(await companyCan(companyId, 'candidate_alerts')).allowed) continue
      const members = await prisma.companyMember.findMany({
        where: { companyId },
        select: { userId: true },
      })
      let recipients = members.map((m) => m.userId)
      if (alert.kind === 'open_to_work' && recipients.length > 0) {
        const recent = await prisma.notification.findMany({
          where: {
            userId: { in: recipients },
            type: 'pool_alert',
            title,
            createdAt: { gt: new Date(Date.now() - OPEN_TO_WORK_WINDOW) },
          },
          select: { userId: true },
        })
        const already = new Set(recent.map((n) => n.userId))
        recipients = recipients.filter((id) => !already.has(id))
      }
      if (recipients.length === 0) continue
      await notify(recipients, {
        type: 'pool_alert',
        title,
        body: `Saved in ${pool.name}.`,
        href: `/employer/pools/${pool.id}`,
      })
      notified += recipients.length
    }
    return notified
  } catch (error) {
    console.error('Saved-candidate alert failed:', error instanceof Error ? error.message : error)
    return 0
  }
}

const esc = (s: string) =>
  s.replace(
    /[&<>"']/g,
    (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!
  )

/**
 * The daily email: every owner and admin who got saved-candidate alerts in the
 * last 24 hours, and has not turned alert emails off, gets one email listing
 * them. Runs from the existing daily cron (no new cron). Without Resend, the
 * bell notifications are all there is (decision 7).
 */
export async function sendDailyAlertEmails(
  now = new Date()
): Promise<{ sent: number; skipped: number }> {
  if (!emailDeliveryConfigured()) return { sent: 0, skipped: 0 }
  const since = new Date(now.getTime() - DAY)
  const alerts = await prisma.notification.findMany({
    where: { type: 'pool_alert', createdAt: { gt: since, lte: now } },
    orderBy: { createdAt: 'desc' },
    select: { userId: true, title: true, body: true, href: true },
    take: 5000,
  })
  const byUser = new Map<string, typeof alerts>()
  for (const a of alerts) byUser.set(a.userId, [...(byUser.get(a.userId) ?? []), a])
  if (byUser.size === 0) return { sent: 0, skipped: 0 }

  // Emails go to owners and admins only (decision 8).
  const managers = await prisma.companyMember.findMany({
    where: { userId: { in: [...byUser.keys()] }, role: { in: ['owner', 'admin'] } },
    select: { userId: true },
  })
  const managerIds = new Set(managers.map((m) => m.userId))
  const users = await prisma.user.findMany({
    where: { id: { in: [...managerIds] } },
    select: {
      id: true,
      email: true,
      name: true,
      emailPreference: { select: { alertEmails: true } },
    },
  })

  const base = getAppUrl()
  let sent = 0
  let skipped = 0
  for (const user of users) {
    if (user.emailPreference && !user.emailPreference.alertEmails) {
      skipped += 1
      continue
    }
    const items = (byUser.get(user.id) ?? []).slice(0, PER_EMAIL)
    if (items.length === 0) continue
    try {
      const token = await newUnsubscribeToken(user.id)
      const unsub = unsubscribeUrl(base, token, 'alerts')
      const list = items
        .map(
          (a) =>
            `<li><a href="${esc(base + (a.href ?? '/employer/pools'))}">${esc(a.title)}</a>${a.body ? ` · ${esc(a.body)}` : ''}</li>`
        )
        .join('')
      const count = `${items.length} ${items.length === 1 ? 'update' : 'updates'}`
      await emailService.sendEmail({
        to: user.email,
        subject: `${count} on your saved candidates`,
        html: `<p>Hi ${esc(user.name.split(' ')[0] || 'there')},</p><p>News about people your team saved on Nexus:</p><ul>${list}</ul><p><a href="${base}/employer/pools">Open your shortlists</a></p><p style="color:#777;font-size:12px">You get this because you are an owner or admin of a company on Nexus. <a href="${unsub}">Stop these emails</a>.</p>`,
        text: `News about people your team saved on Nexus:\n\n${items.map((a) => `- ${a.title}${a.body ? ` · ${a.body}` : ''}\n  ${base}${a.href ?? '/employer/pools'}`).join('\n')}\n\nOpen your shortlists: ${base}/employer/pools\nStop these emails: ${unsub}`,
      })
      sent += 1
    } catch (error) {
      console.error('Alert email failed:', error instanceof Error ? error.message : error)
    }
  }
  return { sent, skipped }
}
