/**
 * Monthly digest of newly verified candidates (block 5 of the feature plan).
 *
 * For each company with active job posts: the people who verified a skill last
 * month (UTC) that one of those jobs asks for. Every team member gets one bell
 * notification; owners and admins also get an email with a one-click
 * unsubscribe link, unless they turned the digest off (decisions 7 and 8).
 *
 * Runs from the existing daily cron (no new cron): it starts on the 1st and,
 * when a run runs out of time, carries on the next days up to the 7th.
 * `CompanyMember.lastDigestAt` makes sure nobody gets the same month twice.
 *
 * Only people employers may already see are listed: public profile,
 * discoverable, and their public, published skills (docs/PRIVACY_AUDIT.md rule 5).
 */

import { prisma } from '@/lib/db'
import { companyCan } from '@/lib/billing/entitlements'
import { notify } from '@/lib/notifications'
import { emailService } from '@/lib/email/client'
import { emailDeliveryConfigured, verifiedForEmployers } from '@/lib/auth/email-verification'
import { getAppUrl } from '@/lib/config/env'
import { newUnsubscribeToken, unsubscribeUrl } from '@/lib/email/preferences'

/** The digest catches up through this day of the month (UTC). */
export const LAST_DIGEST_DAY = 7
/** Companies handled per cron run, at most. */
const COMPANIES_PER_RUN = 40
/** Candidates listed in one digest, at most. */
export const PER_DIGEST = 20
/** Job skills considered per company, at most. */
const MAX_JOB_SKILLS = 100

export interface DigestPeriod {
  /** First instant of last month (UTC). */
  start: Date
  /** First instant of this month (UTC); the period ends just before it. */
  end: Date
  /** "November 2026". */
  label: string
}

export function digestPeriod(now: Date): DigestPeriod {
  const end = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), 1))
  const start = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() - 1, 1))
  const label = start.toLocaleDateString('en-US', {
    month: 'long',
    year: 'numeric',
    timeZone: 'UTC',
  })
  return { start, end, label }
}

export const digestWindowOpen = (now: Date) => now.getUTCDate() <= LAST_DIGEST_DAY

export interface DigestCandidate {
  name: string
  shareableId: string
  /** The matching verified skills, as the candidate named them. */
  skills: string[]
  /** The first of the company's jobs that asks for one of them. */
  jobTitle: string
}

interface Job {
  title: string
  skills: string[]
}

const norm = (s: string) => s.trim().toLowerCase()

/**
 * People (not on the team) who verified, last month, a public published skill
 * one of these jobs asks for. Most matching skills first, then by name.
 */
export async function findDigestCandidates(
  jobs: Job[],
  period: DigestPeriod,
  excludeUserIds: string[]
): Promise<DigestCandidate[]> {
  const jobFor = new Map<string, string>()
  for (const job of jobs) {
    for (const skill of job.skills) {
      const key = norm(skill)
      if (key && !jobFor.has(key)) jobFor.set(key, job.title)
    }
  }
  const wanted = [...jobFor.keys()].slice(0, MAX_JOB_SKILLS)
  if (wanted.length === 0) return []

  const skillWhere = {
    verified: true,
    visibility: 'public',
    status: 'published',
    verifiedAt: { gte: period.start, lt: period.end },
    OR: wanted.map((name) => ({ name: { equals: name, mode: 'insensitive' as const } })),
  }
  const users = await prisma.user.findMany({
    where: {
      publicProfile: true,
      discoverableByEmployers: true,
      ...verifiedForEmployers(),
      id: { notIn: excludeUserIds },
      skills: { some: skillWhere },
    },
    select: {
      name: true,
      shareableId: true,
      skills: { where: skillWhere, select: { name: true }, orderBy: { name: 'asc' } },
    },
    take: 200,
  })

  return users
    .map((u) => {
      const skills = [...new Set(u.skills.map((s) => s.name))]
      return {
        name: u.name,
        shareableId: u.shareableId,
        skills,
        jobTitle: jobFor.get(norm(skills[0] ?? '')) ?? jobs[0].title,
      }
    })
    .filter((c) => c.skills.length > 0)
    .sort((a, b) => b.skills.length - a.skills.length || a.name.localeCompare(b.name))
}

const esc = (s: string) =>
  s.replace(
    /[&<>"']/g,
    (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!
  )

export function digestTitle(count: number): string {
  return `${count} newly verified ${count === 1 ? 'candidate matches' : 'candidates match'} your jobs`
}

export function digestEmail(input: {
  base: string
  firstName: string
  companyName: string
  period: DigestPeriod
  candidates: DigestCandidate[]
  unsubscribe: string
}): { subject: string; html: string; text: string } {
  const { base, firstName, companyName, period, candidates, unsubscribe } = input
  const shown = candidates.slice(0, PER_DIGEST)
  const more = candidates.length - shown.length
  const link = (c: DigestCandidate) => `${base}/share/${encodeURIComponent(c.shareableId)}`
  const line = (c: DigestCandidate) => `${c.name}: ${c.skills.join(', ')} (for ${c.jobTitle})`
  const moreLine = more > 0 ? `And ${more} more in talent search.` : ''
  const subject = `${digestTitle(candidates.length)} (${period.label})`
  const html =
    `<p>Hi ${esc(firstName || 'there')},</p>` +
    `<p>In ${esc(period.label)}, these people verified skills that ${esc(companyName)}’s jobs ask for on Nexus:</p>` +
    `<ul>${shown
      .map(
        (c) =>
          `<li><a href="${esc(link(c))}">${esc(c.name)}</a>: ${esc(c.skills.join(', '))} <span style="color:#777">(for ${esc(c.jobTitle)})</span></li>`
      )
      .join('')}</ul>` +
    (moreLine ? `<p>${esc(moreLine)}</p>` : '') +
    `<p><a href="${base}/employer/talent">Open talent search</a></p>` +
    `<p style="color:#777;font-size:12px">You get this monthly digest because you are an owner or admin of ${esc(companyName)} on Nexus. <a href="${esc(unsubscribe)}">Stop these emails</a>.</p>`
  const text =
    `In ${period.label}, these people verified skills that ${companyName}’s jobs ask for on Nexus:\n\n` +
    shown.map((c) => `- ${line(c)}\n  ${link(c)}`).join('\n') +
    (moreLine ? `\n\n${moreLine}` : '') +
    `\n\nOpen talent search: ${base}/employer/talent\nStop these emails: ${unsubscribe}`
  return { subject, html, text }
}

export interface DigestReport {
  ran: boolean
  companies: number
  notified: number
  emailed: number
  skipped: number
  remaining: boolean
}

/**
 * Send this month's digest to the companies that have not had it yet, until
 * the deadline (a time in ms) or the per-run cap. Never throws for one company:
 * a failure there is logged, and that company is tried again the next day.
 */
export async function sendMonthlyDigest(
  now = new Date(),
  deadline = Date.now() + 20_000
): Promise<DigestReport> {
  const report: DigestReport = {
    ran: false,
    companies: 0,
    notified: 0,
    emailed: 0,
    skipped: 0,
    remaining: false,
  }
  if (!digestWindowOpen(now)) return report
  report.ran = true
  if (Date.now() > deadline) {
    report.remaining = true
    return report
  }
  const period = digestPeriod(now)
  const notThisMonth = { OR: [{ lastDigestAt: null }, { lastDigestAt: { lt: period.end } }] }

  const companies = await prisma.company.findMany({
    where: {
      jobListings: { some: { status: 'active' } },
      members: { some: notThisMonth },
    },
    select: { id: true, name: true },
    orderBy: { createdAt: 'asc' },
    take: COMPANIES_PER_RUN + 1,
  })
  report.remaining = companies.length > COMPANIES_PER_RUN
  const sendEmails = emailDeliveryConfigured()
  const base = getAppUrl()

  for (const company of companies.slice(0, COMPANIES_PER_RUN)) {
    if (Date.now() > deadline) {
      report.remaining = true
      break
    }
    try {
      const members = await prisma.companyMember.findMany({
        where: { companyId: company.id },
        select: {
          id: true,
          userId: true,
          role: true,
          lastDigestAt: true,
          user: {
            select: {
              email: true,
              name: true,
              emailPreference: { select: { digestEmails: true } },
            },
          },
        },
      })
      const due = members.filter((m) => !m.lastDigestAt || m.lastDigestAt < period.end)
      const markDone = () =>
        prisma.companyMember.updateMany({
          where: { id: { in: due.map((m) => m.id) } },
          data: { lastDigestAt: now },
        })

      if (!(await companyCan(company.id, 'verified_digest')).allowed) {
        await markDone()
        report.skipped += 1
        continue
      }
      const jobs = await prisma.jobListing.findMany({
        where: { companyId: company.id, status: 'active' },
        select: { title: true, skills: true },
        orderBy: { createdAt: 'desc' },
      })
      const candidates = await findDigestCandidates(
        jobs,
        period,
        members.map((m) => m.userId)
      )
      report.companies += 1
      if (candidates.length === 0 || due.length === 0) {
        await markDone()
        continue
      }

      await notify(
        due.map((m) => m.userId),
        {
          type: 'verified_digest',
          title: digestTitle(candidates.length),
          body: `Verified in ${period.label}: ${candidates
            .slice(0, 3)
            .map((c) => c.name)
            .join(', ')}${candidates.length > 3 ? ' and others' : ''}.`,
          href: '/employer/talent',
        }
      )
      report.notified += due.length

      if (sendEmails) {
        for (const m of due) {
          if (m.role !== 'owner' && m.role !== 'admin') continue
          if (m.user.emailPreference && !m.user.emailPreference.digestEmails) continue
          try {
            const token = await newUnsubscribeToken(m.userId)
            const email = digestEmail({
              base,
              firstName: m.user.name.split(' ')[0] ?? '',
              companyName: company.name,
              period,
              candidates,
              unsubscribe: unsubscribeUrl(base, token, 'digest'),
            })
            await emailService.sendEmail({ to: m.user.email, ...email })
            report.emailed += 1
          } catch (error) {
            console.error('Digest email failed:', error instanceof Error ? error.message : error)
          }
        }
      }
      await markDone()
    } catch (error) {
      console.error('Digest failed for a company:', error instanceof Error ? error.message : error)
    }
  }
  return report
}
