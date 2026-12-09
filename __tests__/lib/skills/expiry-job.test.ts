/**
 * @jest-environment node
 */

import { expiryEmail, runSkillExpiry } from '@/lib/skills/expiry-job'

jest.mock('@/lib/db', () => {
  const prisma = {
    skill: { findMany: jest.fn(), updateMany: jest.fn() },
    skillHistory: { create: jest.fn() },
    activity: { create: jest.fn() },
    $transaction: jest.fn(),
  }
  prisma.$transaction.mockImplementation((fn: (tx: unknown) => unknown) => fn(prisma))
  return { prisma }
})
jest.mock('@/lib/notifications', () => ({ notify: jest.fn() }))
jest.mock('@/lib/email/client', () => ({ emailService: { sendEmail: jest.fn() } }))
jest.mock('@/lib/auth/email-verification', () => ({ emailDeliveryConfigured: jest.fn() }))
jest.mock('@/lib/skills/verified-at', () => ({ fillMissingVerifiedAt: jest.fn() }))

const { prisma } = jest.requireMock('@/lib/db') as {
  prisma: {
    skill: { findMany: jest.Mock; updateMany: jest.Mock }
    skillHistory: { create: jest.Mock }
    activity: { create: jest.Mock }
  }
}
const { notify } = jest.requireMock('@/lib/notifications') as { notify: jest.Mock }
const { emailService } = jest.requireMock('@/lib/email/client') as {
  emailService: { sendEmail: jest.Mock }
}
const { emailDeliveryConfigured } = jest.requireMock('@/lib/auth/email-verification') as {
  emailDeliveryConfigured: jest.Mock
}
const { fillMissingVerifiedAt } = jest.requireMock('@/lib/skills/verified-at') as {
  fillMissingVerifiedAt: jest.Mock
}

const NOW = new Date('2026-12-09T08:00:00Z')
const user = { id: 'u1', email: 'person@example.com', name: 'Sam', emailVerified: true }
const skill = (over: Record<string, unknown>) => ({
  id: 's1',
  name: 'TypeScript',
  verified: true,
  reminderSentAt: null,
  updatedAt: new Date('2026-02-01T00:00:00Z'),
  user,
  ...over,
})

/** findMany is called for: undated skills, reminder candidates, expired skills. */
function lists(undated: unknown[], soon: unknown[], due: unknown[]) {
  prisma.skill.findMany
    .mockResolvedValueOnce(undated)
    .mockResolvedValueOnce(soon)
    .mockResolvedValueOnce(due)
}

beforeEach(() => {
  jest.clearAllMocks()
  fillMissingVerifiedAt.mockResolvedValue(new Map())
  prisma.skill.updateMany.mockResolvedValue({ count: 1 })
  emailDeliveryConfigured.mockReturnValue(true)
})

describe('runSkillExpiry', () => {
  it('does nothing when no skill is near or past 12 months', async () => {
    lists([], [], [])
    expect(await runSkillExpiry(NOW)).toEqual({ datesFilled: 0, reminded: 0, expired: 0 })
    expect(notify).not.toHaveBeenCalled()
  })

  it('looks only at verified skills in the right date windows', async () => {
    lists([], [], [])
    await runSkillExpiry(NOW)
    const [undated, soon, due] = prisma.skill.findMany.mock.calls.map((c) => c[0].where)
    expect(undated).toEqual({ verified: true, verifiedAt: null })
    expect(soon).toEqual({
      verified: true,
      verifiedAt: {
        gt: new Date('2025-12-09T08:00:00Z'),
        lte: new Date('2026-01-08T08:00:00Z'),
      },
    })
    expect(due).toEqual({ verified: true, verifiedAt: { lte: new Date('2025-12-09T08:00:00Z') } })
  })

  it('fills in missing verified dates first', async () => {
    const undated = [{ id: 's9', verified: true, verifiedAt: null, updatedAt: NOW }]
    fillMissingVerifiedAt.mockResolvedValue(new Map([['s9', NOW]]))
    lists(undated, [], [])
    expect((await runSkillExpiry(NOW)).datesFilled).toBe(1)
    expect(fillMissingVerifiedAt).toHaveBeenCalledWith(undated)
  })

  it('sends one 30-day reminder by bell and email and records it', async () => {
    const verifiedAt = new Date('2025-12-20T00:00:00Z')
    lists([], [skill({ verifiedAt })], [])
    expect((await runSkillExpiry(NOW)).reminded).toBe(1)
    expect(prisma.skill.updateMany).toHaveBeenCalledWith({
      where: { id: 's1', verified: true, verifiedAt, reminderSentAt: null },
      data: { reminderSentAt: NOW, updatedAt: new Date('2026-02-01T00:00:00Z') },
    })
    expect(notify).toHaveBeenCalledWith(['u1'], expect.objectContaining({ type: 'skill_expiry' }))
    expect(notify.mock.calls[0][1].title).toMatch(/TypeScript verification ends in \d+ days/)
    expect(emailService.sendEmail).toHaveBeenCalledWith(
      expect.objectContaining({ to: 'person@example.com' })
    )
  })

  it('skips a reminder that was already sent for this verification', async () => {
    lists([], [skill({ verifiedAt: new Date('2025-12-20T00:00:00Z'), reminderSentAt: NOW })], [])
    expect((await runSkillExpiry(NOW)).reminded).toBe(0)
    expect(notify).not.toHaveBeenCalled()
  })

  it('skips a reminder another run already claimed', async () => {
    prisma.skill.updateMany.mockResolvedValue({ count: 0 })
    lists([], [skill({ verifiedAt: new Date('2025-12-20T00:00:00Z') })], [])
    expect((await runSkillExpiry(NOW)).reminded).toBe(0)
    expect(notify).not.toHaveBeenCalled()
  })

  it('uses the bell only when email is not configured or not confirmed', async () => {
    emailDeliveryConfigured.mockReturnValue(false)
    lists([], [skill({ verifiedAt: new Date('2025-12-20T00:00:00Z') })], [])
    await runSkillExpiry(NOW)
    expect(notify).toHaveBeenCalled()
    expect(emailService.sendEmail).not.toHaveBeenCalled()

    jest.clearAllMocks()
    emailDeliveryConfigured.mockReturnValue(true)
    prisma.skill.updateMany.mockResolvedValue({ count: 1 })
    fillMissingVerifiedAt.mockResolvedValue(new Map())
    lists(
      [],
      [
        skill({
          verifiedAt: new Date('2025-12-20T00:00:00Z'),
          user: { ...user, emailVerified: false },
        }),
      ],
      []
    )
    await runSkillExpiry(NOW)
    expect(notify).toHaveBeenCalled()
    expect(emailService.sendEmail).not.toHaveBeenCalled()
  })

  it('ends a verification after 12 months, with a history entry and a notice', async () => {
    const verifiedAt = new Date('2025-12-01T00:00:00Z')
    lists([], [], [skill({ verifiedAt })])
    expect((await runSkillExpiry(NOW)).expired).toBe(1)
    expect(prisma.skill.updateMany).toHaveBeenCalledWith({
      where: { id: 's1', verified: true, verifiedAt },
      data: { verified: false, reminderSentAt: NOW },
    })
    expect(prisma.skillHistory.create).toHaveBeenCalledWith({
      data: expect.objectContaining({
        skillId: 's1',
        changes: [expect.objectContaining({ field: 'verified', oldValue: true, newValue: false })],
      }),
    })
    expect(notify.mock.calls[0][1].title).toBe('TypeScript is no longer verified')
    expect(emailService.sendEmail.mock.calls[0][0].subject).toBe(
      'Your TypeScript verification has ended'
    )
  })

  it('leaves a skill alone when it was re-verified in the meantime', async () => {
    prisma.skill.updateMany.mockResolvedValue({ count: 0 })
    lists([], [], [skill({ verifiedAt: new Date('2025-12-01T00:00:00Z') })])
    expect((await runSkillExpiry(NOW)).expired).toBe(0)
    expect(prisma.skillHistory.create).not.toHaveBeenCalled()
    expect(notify).not.toHaveBeenCalled()
  })

  it('keeps going when an email fails', async () => {
    emailService.sendEmail.mockRejectedValue(new Error('down'))
    jest.spyOn(console, 'error').mockImplementation(() => {})
    lists([], [], [skill({ verifiedAt: new Date('2025-12-01T00:00:00Z') })])
    expect((await runSkillExpiry(NOW)).expired).toBe(1)
  })
})

describe('expiryEmail', () => {
  it('escapes names people choose', () => {
    const email = expiryEmail({
      personName: '<b>Sam</b>',
      skillName: '<script>x</script>',
      expiresAt: new Date('2027-01-01T00:00:00Z'),
      expired: false,
      url: 'https://example.com/verification',
    })
    expect(email.html).not.toContain('<script>x')
    expect(email.html).not.toContain('<b>Sam')
    expect(email.text).toContain('January 1, 2027')
  })
})
