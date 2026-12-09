/**
 * @jest-environment node
 */

import {
  digestEmail,
  digestPeriod,
  digestTitle,
  digestWindowOpen,
  findDigestCandidates,
  sendMonthlyDigest,
} from '@/lib/employer/digest'

jest.mock('@/lib/db', () => ({
  prisma: {
    company: { findMany: jest.fn() },
    companyMember: { findMany: jest.fn(), updateMany: jest.fn() },
    jobListing: { findMany: jest.fn() },
    user: { findMany: jest.fn() },
    notification: { createMany: jest.fn() },
    emailPreference: { upsert: jest.fn() },
  },
}))
jest.mock('@/lib/billing/entitlements', () => ({
  companyCan: jest.fn(async () => ({ allowed: true, plan: 'free' })),
}))
jest.mock('@/lib/email/client', () => ({ emailService: { sendEmail: jest.fn() } }))
jest.mock('@/lib/auth/email-verification', () => ({
  emailDeliveryConfigured: jest.fn(() => true),
  verifiedForEmployers: jest.fn(() => ({ emailVerified: true })),
}))
jest.mock('@/lib/config/env', () => ({ getAppUrl: () => 'https://app.test' }))

const { prisma } = jest.requireMock('@/lib/db')
const { companyCan } = jest.requireMock('@/lib/billing/entitlements')
const { emailService } = jest.requireMock('@/lib/email/client')
const { emailDeliveryConfigured } = jest.requireMock('@/lib/auth/email-verification')

const DEC_1 = new Date('2026-12-01T06:00:00Z')
const FAR = () => Date.now() + 60_000

const member = (
  id: string,
  role: string,
  opts: { lastDigestAt?: Date | null; digestEmails?: boolean } = {}
) => ({
  id: `m-${id}`,
  userId: id,
  role,
  lastDigestAt: opts.lastDigestAt ?? null,
  user: {
    email: `${id}@example.test`,
    name: `${id.toUpperCase()} Person`,
    emailPreference: opts.digestEmails === undefined ? null : { digestEmails: opts.digestEmails },
  },
})

function setup(
  members = [member('own', 'owner'), member('adm', 'admin'), member('rec', 'recruiter')]
) {
  prisma.company.findMany.mockResolvedValue([{ id: 'c1', name: 'Acme' }])
  prisma.companyMember.findMany.mockResolvedValue(members)
  prisma.jobListing.findMany.mockResolvedValue([
    { title: 'Backend engineer', skills: ['Python', 'SQL'] },
  ])
  prisma.user.findMany.mockResolvedValue([
    { name: 'Ada Example', shareableId: 'sh1', skills: [{ name: 'python' }] },
  ])
}

beforeEach(() => {
  jest.clearAllMocks()
  emailDeliveryConfigured.mockReturnValue(true)
  companyCan.mockResolvedValue({ allowed: true, plan: 'free' })
})

describe('digest period and window', () => {
  it('covers the whole previous calendar month in UTC', () => {
    const p = digestPeriod(new Date('2026-12-03T23:59:00Z'))
    expect(p.start.toISOString()).toBe('2026-11-01T00:00:00.000Z')
    expect(p.end.toISOString()).toBe('2026-12-01T00:00:00.000Z')
    expect(p.label).toBe('November 2026')
  })

  it('wraps to December of last year in January', () => {
    const p = digestPeriod(new Date('2027-01-01T00:10:00Z'))
    expect(p.start.toISOString()).toBe('2026-12-01T00:00:00.000Z')
    expect(p.label).toBe('December 2026')
  })

  it('runs from the 1st through the 7th only', () => {
    expect(digestWindowOpen(new Date('2026-12-01T00:00:00Z'))).toBe(true)
    expect(digestWindowOpen(new Date('2026-12-07T23:00:00Z'))).toBe(true)
    expect(digestWindowOpen(new Date('2026-12-08T00:00:00Z'))).toBe(false)
  })
})

describe('findDigestCandidates', () => {
  const period = digestPeriod(DEC_1)

  it('asks only for visible people and their public, published skills verified last month', async () => {
    prisma.user.findMany.mockResolvedValue([])
    await findDigestCandidates([{ title: 'Dev', skills: ['Python', ' python ', 'SQL'] }], period, [
      'team1',
    ])
    const where = prisma.user.findMany.mock.calls[0][0].where
    expect(where).toMatchObject({
      publicProfile: true,
      discoverableByEmployers: true,
      emailVerified: true,
      id: { notIn: ['team1'] },
    })
    const skill = where.skills.some
    expect(skill).toMatchObject({
      verified: true,
      visibility: 'public',
      status: 'published',
      verifiedAt: { gte: period.start, lt: period.end },
    })
    expect(skill.OR).toEqual([
      { name: { equals: 'python', mode: 'insensitive' } },
      { name: { equals: 'sql', mode: 'insensitive' } },
    ])
    // The listed skills use the same filter, so private skills never leak.
    expect(prisma.user.findMany.mock.calls[0][0].select.skills.where).toBe(skill)
  })

  it('does not query when the jobs list no skills', async () => {
    expect(await findDigestCandidates([{ title: 'Dev', skills: [] }], period, [])).toEqual([])
    expect(prisma.user.findMany).not.toHaveBeenCalled()
  })

  it('sorts by matching skills and names the job', async () => {
    prisma.user.findMany.mockResolvedValue([
      { name: 'Bo', shareableId: 'b', skills: [{ name: 'SQL' }] },
      { name: 'Al', shareableId: 'a', skills: [{ name: 'Python' }, { name: 'SQL' }] },
    ])
    const out = await findDigestCandidates(
      [
        { title: 'Data analyst', skills: ['sql'] },
        { title: 'Backend', skills: ['python'] },
      ],
      period,
      []
    )
    expect(out.map((c) => c.name)).toEqual(['Al', 'Bo'])
    expect(out[0].jobTitle).toBe('Backend')
    expect(out[1].jobTitle).toBe('Data analyst')
  })
})

describe('sendMonthlyDigest', () => {
  it('does nothing after the 7th', async () => {
    const r = await sendMonthlyDigest(new Date('2026-12-08T06:00:00Z'), FAR())
    expect(r.ran).toBe(false)
    expect(prisma.company.findMany).not.toHaveBeenCalled()
  })

  it('looks only at companies with active jobs and a member not yet sent this month', async () => {
    prisma.company.findMany.mockResolvedValue([])
    await sendMonthlyDigest(DEC_1, FAR())
    expect(prisma.company.findMany.mock.calls[0][0].where).toEqual({
      jobListings: { some: { status: 'active' } },
      members: {
        some: {
          OR: [{ lastDigestAt: null }, { lastDigestAt: { lt: new Date('2026-12-01T00:00:00Z') } }],
        },
      },
    })
  })

  it('rings every team member and emails owners and admins only, with an unsubscribe link', async () => {
    setup()
    const r = await sendMonthlyDigest(DEC_1, FAR())
    expect(r).toMatchObject({ ran: true, companies: 1, notified: 3, emailed: 2 })

    const bell = prisma.notification.createMany.mock.calls[0][0].data
    expect(bell.map((n: { userId: string }) => n.userId).sort()).toEqual(['adm', 'own', 'rec'])
    expect(bell[0]).toMatchObject({
      type: 'verified_digest',
      title: '1 newly verified candidate matches your jobs',
      href: '/employer/talent',
    })

    const to = emailService.sendEmail.mock.calls.map((c: [{ to: string }]) => c[0].to).sort()
    expect(to).toEqual(['adm@example.test', 'own@example.test'])
    const mail = emailService.sendEmail.mock.calls[0][0]
    expect(mail.subject).toBe('1 newly verified candidate matches your jobs (November 2026)')
    expect(mail.html).toContain('https://app.test/share/sh1')
    expect(mail.html).toMatch(/\/api\/email\/unsubscribe\?list=digest&amp;token=/)
    expect(mail.text).toContain(
      'Stop these emails: https://app.test/api/email/unsubscribe?list=digest&token='
    )

    expect(prisma.companyMember.updateMany).toHaveBeenCalledWith({
      where: { id: { in: ['m-own', 'm-adm', 'm-rec'] } },
      data: { lastDigestAt: DEC_1 },
    })
  })

  it('skips members who already had this month, and people who turned the digest off', async () => {
    setup([
      member('own', 'owner', { digestEmails: false }),
      member('adm', 'admin', { lastDigestAt: new Date('2026-12-01T01:00:00Z') }),
      member('rec', 'recruiter'),
    ])
    const r = await sendMonthlyDigest(DEC_1, FAR())
    expect(r.notified).toBe(2)
    expect(r.emailed).toBe(0)
    expect(emailService.sendEmail).not.toHaveBeenCalled()
    expect(prisma.companyMember.updateMany.mock.calls[0][0].where).toEqual({
      id: { in: ['m-own', 'm-rec'] },
    })
  })

  it('still rings the bell without Resend, and sends no email', async () => {
    setup()
    emailDeliveryConfigured.mockReturnValue(false)
    const r = await sendMonthlyDigest(DEC_1, FAR())
    expect(r.notified).toBe(3)
    expect(emailService.sendEmail).not.toHaveBeenCalled()
  })

  it('sends nothing when no one matches, but marks the month done', async () => {
    setup()
    prisma.user.findMany.mockResolvedValue([])
    await sendMonthlyDigest(DEC_1, FAR())
    expect(prisma.notification.createMany).not.toHaveBeenCalled()
    expect(emailService.sendEmail).not.toHaveBeenCalled()
    expect(prisma.companyMember.updateMany).toHaveBeenCalled()
  })

  it('skips a company the plan gate refuses', async () => {
    setup()
    companyCan.mockResolvedValue({ allowed: false, plan: 'free', reason: 'no', upgradeTo: null })
    const r = await sendMonthlyDigest(DEC_1, FAR())
    expect(companyCan).toHaveBeenCalledWith('c1', 'verified_digest')
    expect(r.skipped).toBe(1)
    expect(prisma.notification.createMany).not.toHaveBeenCalled()
  })

  it('stops at the deadline and leaves the rest for the next day', async () => {
    setup()
    const r = await sendMonthlyDigest(DEC_1, Date.now() - 1)
    expect(r.remaining).toBe(true)
    expect(prisma.notification.createMany).not.toHaveBeenCalled()
    expect(prisma.companyMember.updateMany).not.toHaveBeenCalled()
  })

  it('keeps going when one email fails', async () => {
    setup()
    emailService.sendEmail.mockRejectedValueOnce(new Error('boom'))
    const r = await sendMonthlyDigest(DEC_1, FAR())
    expect(r.emailed).toBe(1)
    expect(prisma.companyMember.updateMany).toHaveBeenCalled()
  })
})

describe('digest email', () => {
  it('escapes names and caps the list', () => {
    const candidates = Array.from({ length: 23 }, (_, i) => ({
      name: i === 0 ? '<b>Eve</b>' : `P${i}`,
      shareableId: `s${i}`,
      skills: ['SQL'],
      jobTitle: 'Dev',
    }))
    const mail = digestEmail({
      base: 'https://app.test',
      firstName: 'Kim',
      companyName: 'Acme & Co',
      period: digestPeriod(DEC_1),
      candidates,
      unsubscribe: 'https://app.test/api/email/unsubscribe?list=digest&token=x',
    })
    expect(mail.html).not.toContain('<b>Eve</b>')
    expect(mail.html).toContain('&lt;b&gt;Eve&lt;/b&gt;')
    expect(mail.html).toContain('Acme &amp; Co')
    expect((mail.html.match(/<li>/g) ?? []).length).toBe(20)
    expect(mail.text).toContain('And 3 more in talent search.')
    expect(digestTitle(23)).toBe('23 newly verified candidates match your jobs')
  })
})
