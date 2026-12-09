/**
 * @jest-environment node
 */

import {
  addPoolMember,
  cleanNote,
  poolMemberRows,
  removePoolMember,
} from '@/lib/employer/pool-members'
import { alertSavedCandidate, alertTitle, sendDailyAlertEmails } from '@/lib/employer/alerts'
import { hashUnsubscribeToken, unsubscribeFromList } from '@/lib/email/preferences'

jest.mock('@/lib/db', () => {
  const prisma = {
    talentPool: { findMany: jest.fn(), update: jest.fn() },
    talentPoolCandidate: {
      findMany: jest.fn(),
      createMany: jest.fn(),
      upsert: jest.fn(),
      deleteMany: jest.fn(),
    },
    user: { findFirst: jest.fn(), findMany: jest.fn() },
    companyMember: { findMany: jest.fn() },
    notification: { findMany: jest.fn(), createMany: jest.fn() },
    emailPreference: { upsert: jest.fn(), updateMany: jest.fn() },
    $transaction: jest.fn(),
  }
  prisma.$transaction.mockImplementation(async (fn: (tx: unknown) => unknown) => fn(prisma))
  return { prisma }
})
jest.mock('@/lib/billing/entitlements', () => ({
  companyCan: jest.fn(async () => ({ allowed: true, plan: 'free' })),
}))
jest.mock('@/lib/email/client', () => ({ emailService: { sendEmail: jest.fn() } }))
jest.mock('@/lib/auth/email-verification', () => ({ emailDeliveryConfigured: jest.fn(() => true) }))
jest.mock('@/lib/config/env', () => ({ getAppUrl: () => 'https://app.test' }))

const { prisma } = jest.requireMock('@/lib/db')
const { companyCan } = jest.requireMock('@/lib/billing/entitlements')
const { emailService } = jest.requireMock('@/lib/email/client')
const { emailDeliveryConfigured } = jest.requireMock('@/lib/auth/email-verification')

beforeEach(() => {
  jest.clearAllMocks()
  prisma.$transaction.mockImplementation(async (fn: (tx: unknown) => unknown) => fn(prisma))
})

describe('pool members', () => {
  it('copies members saved by the old code into the table, in pool order', async () => {
    const pool = { id: 'p1', candidateIds: ['u2', 'u1', 'gone'] }
    const row = (userId: string) => ({
      userId,
      note: null,
      addedBy: null,
      createdAt: new Date(),
      updatedAt: new Date(),
    })
    prisma.talentPoolCandidate.findMany
      .mockResolvedValueOnce([row('u1')])
      .mockResolvedValueOnce([row('u1'), row('u2')])
    prisma.user.findMany.mockResolvedValue([{ id: 'u2' }]) // 'gone' no longer exists

    const rows = await poolMemberRows(pool)

    expect(prisma.talentPoolCandidate.createMany).toHaveBeenCalledWith({
      data: [{ poolId: 'p1', userId: 'u2' }],
      skipDuplicates: true,
    })
    expect(rows.map((r) => r.userId)).toEqual(['u2', 'u1'])
  })

  it('does not write when every member already has a row', async () => {
    prisma.talentPoolCandidate.findMany.mockResolvedValue([{ userId: 'u1' }])
    await poolMemberRows({ id: 'p1', candidateIds: ['u1'] })
    expect(prisma.talentPoolCandidate.createMany).not.toHaveBeenCalled()
  })

  it('adds to the array and the table together, recording who saved them', async () => {
    prisma.talentPool.update.mockResolvedValue({ id: 'p1', candidateIds: ['u1', 'u2'] })
    await addPoolMember({ id: 'p1', candidateIds: ['u1'] }, 'u2', 'me')
    expect(prisma.talentPool.update).toHaveBeenCalledWith({
      where: { id: 'p1' },
      data: { candidateIds: ['u1', 'u2'] },
    })
    expect(prisma.talentPoolCandidate.upsert).toHaveBeenCalledWith({
      where: { poolId_userId: { poolId: 'p1', userId: 'u2' } },
      create: { poolId: 'p1', userId: 'u2', addedBy: 'me' },
      update: {},
    })
  })

  it('removes from the array and the table together', async () => {
    prisma.talentPool.update.mockResolvedValue({ id: 'p1', candidateIds: ['u1'] })
    await removePoolMember({ id: 'p1', candidateIds: ['u1', 'u2'] }, 'u2')
    expect(prisma.talentPool.update).toHaveBeenCalledWith({
      where: { id: 'p1' },
      data: { candidateIds: ['u1'] },
    })
    expect(prisma.talentPoolCandidate.deleteMany).toHaveBeenCalledWith({
      where: { poolId: 'p1', userId: 'u2' },
    })
  })

  it('treats a blank note as no note and trims the rest', () => {
    expect(cleanNote('   ')).toBeNull()
    expect(cleanNote(null)).toBeNull()
    expect(cleanNote('  Call back Tuesday ')).toBe('Call back Tuesday')
    expect(cleanNote('x'.repeat(3000))).toHaveLength(2000)
  })
})

describe('saved-candidate alerts', () => {
  it('names the event', () => {
    expect(alertTitle('Ada', { kind: 'skill_verified', skillName: 'Go' })).toBe('Ada verified Go')
    expect(alertTitle('Ada', { kind: 'open_to_work' })).toBe('Ada is now open to work')
  })

  it('stays quiet while the person is hidden from employers', async () => {
    prisma.user.findFirst.mockResolvedValue(null)
    expect(await alertSavedCandidate('u1', { kind: 'open_to_work' })).toBe(0)
    expect(prisma.user.findFirst).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { id: 'u1', publicProfile: true, discoverableByEmployers: true },
      })
    )
    expect(prisma.notification.createMany).not.toHaveBeenCalled()
  })

  it('tells every team member of each company once, linking to its first pool', async () => {
    prisma.user.findFirst.mockResolvedValue({ name: 'Ada' })
    prisma.talentPool.findMany.mockResolvedValue([
      { id: 'p1', name: 'Backend', companyId: 'c1' },
      { id: 'p2', name: 'Later', companyId: 'c1' },
      { id: 'p3', name: 'Go people', companyId: 'c2' },
    ])
    prisma.companyMember.findMany
      .mockResolvedValueOnce([{ userId: 'a' }, { userId: 'b' }])
      .mockResolvedValueOnce([{ userId: 'c' }])

    const n = await alertSavedCandidate('u1', { kind: 'skill_verified', skillName: 'Go' })

    expect(n).toBe(3)
    expect(prisma.notification.createMany).toHaveBeenCalledTimes(2)
    expect(prisma.notification.createMany.mock.calls[0][0].data).toEqual([
      expect.objectContaining({
        userId: 'a',
        type: 'pool_alert',
        title: 'Ada verified Go',
        href: '/employer/pools/p1',
        body: 'Saved in Backend.',
      }),
      expect.objectContaining({ userId: 'b' }),
    ])
    expect(prisma.notification.createMany.mock.calls[1][0].data).toEqual([
      expect.objectContaining({ userId: 'c', href: '/employer/pools/p3' }),
    ])
  })

  it('skips companies whose plan does not include alerts', async () => {
    prisma.user.findFirst.mockResolvedValue({ name: 'Ada' })
    prisma.talentPool.findMany.mockResolvedValue([{ id: 'p1', name: 'X', companyId: 'c1' }])
    companyCan.mockResolvedValueOnce({ allowed: false })
    expect(await alertSavedCandidate('u1', { kind: 'open_to_work' })).toBe(0)
    expect(companyCan).toHaveBeenCalledWith('c1', 'candidate_alerts')
    expect(prisma.notification.createMany).not.toHaveBeenCalled()
  })

  it('sends "open to work" at most once a week per team member', async () => {
    prisma.user.findFirst.mockResolvedValue({ name: 'Ada' })
    prisma.talentPool.findMany.mockResolvedValue([{ id: 'p1', name: 'X', companyId: 'c1' }])
    prisma.companyMember.findMany.mockResolvedValue([{ userId: 'a' }, { userId: 'b' }])
    prisma.notification.findMany.mockResolvedValue([{ userId: 'a' }])
    expect(await alertSavedCandidate('u1', { kind: 'open_to_work' })).toBe(1)
    expect(prisma.notification.createMany.mock.calls[0][0].data).toEqual([
      expect.objectContaining({ userId: 'b' }),
    ])
  })

  it('never throws', async () => {
    prisma.user.findFirst.mockRejectedValue(new Error('db down'))
    jest.spyOn(console, 'error').mockImplementation(() => {})
    await expect(alertSavedCandidate('u1', { kind: 'open_to_work' })).resolves.toBe(0)
  })
})

describe('daily alert emails', () => {
  it('does nothing without email delivery', async () => {
    emailDeliveryConfigured.mockReturnValueOnce(false)
    expect(await sendDailyAlertEmails()).toEqual({ sent: 0, skipped: 0 })
    expect(prisma.notification.findMany).not.toHaveBeenCalled()
  })

  it('emails owners and admins who kept alert emails on, with an unsubscribe link', async () => {
    prisma.notification.findMany.mockResolvedValue([
      {
        userId: 'owner',
        title: 'Ada verified Go',
        body: 'Saved in Backend.',
        href: '/employer/pools/p1',
      },
      { userId: 'recruiter', title: 'Ada verified Go', body: null, href: '/employer/pools/p1' },
      { userId: 'optedOut', title: 'Ada verified Go', body: null, href: '/employer/pools/p1' },
    ])
    prisma.companyMember.findMany.mockResolvedValue([{ userId: 'owner' }, { userId: 'optedOut' }])
    prisma.user.findMany.mockResolvedValue([
      { id: 'owner', email: 'o@x.test', name: 'Olu Ade', emailPreference: null },
      { id: 'optedOut', email: 'p@x.test', name: 'P', emailPreference: { alertEmails: false } },
    ])

    const result = await sendDailyAlertEmails(new Date('2026-12-09T06:30:00Z'))

    expect(prisma.companyMember.findMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: expect.objectContaining({ role: { in: ['owner', 'admin'] } }),
      })
    )
    expect(result).toEqual({ sent: 1, skipped: 1 })
    expect(emailService.sendEmail).toHaveBeenCalledTimes(1)
    const email = emailService.sendEmail.mock.calls[0][0]
    expect(email.to).toBe('o@x.test')
    expect(email.subject).toBe('1 update on your saved candidates')
    expect(email.html).toContain('Ada verified Go')
    expect(email.html).toContain('https://app.test/api/email/unsubscribe?list=alerts&token=')
    // Only the token's hash is stored.
    const stored = prisma.emailPreference.upsert.mock.calls[0][0]
    const token = new URL(email.html.match(/href="([^"]*unsubscribe[^"]*)"/)[1]).searchParams.get(
      'token'
    )
    expect(stored.create.unsubscribeTokenHash).toBe(hashUnsubscribeToken(token!))
  })
})

describe('unsubscribe', () => {
  it('turns off only the chosen list, by token hash', async () => {
    prisma.emailPreference.updateMany.mockResolvedValue({ count: 1 })
    const token = 'a'.repeat(32)
    expect(await unsubscribeFromList(token, 'alerts')).toBe(true)
    expect(prisma.emailPreference.updateMany).toHaveBeenCalledWith({
      where: { unsubscribeTokenHash: hashUnsubscribeToken(token) },
      data: { alertEmails: false },
    })
  })

  it('refuses malformed and unknown tokens', async () => {
    expect(await unsubscribeFromList('short', 'alerts')).toBe(false)
    expect(prisma.emailPreference.updateMany).not.toHaveBeenCalled()
    prisma.emailPreference.updateMany.mockResolvedValue({ count: 0 })
    expect(await unsubscribeFromList('b'.repeat(32), 'digest')).toBe(false)
  })
})
