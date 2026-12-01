/**
 * @jest-environment node
 */

import { clearPrelaunchAccessCache, getSessionUserId } from '@/lib/auth/session'

jest.mock('next/headers', () => ({
  cookies: async () => ({ get: () => ({ value: 'token' }) }),
}))
jest.mock('@/lib/db', () => ({
  prisma: {
    session: { findUnique: jest.fn() },
    user: { findUnique: jest.fn() },
  },
}))

const { prisma } = jest.requireMock('@/lib/db') as {
  prisma: { session: { findUnique: jest.Mock }; user: { findUnique: jest.Mock } }
}

const ENV = { ...process.env }
beforeEach(() => {
  jest.clearAllMocks()
  clearPrelaunchAccessCache()
  process.env.PRELAUNCH_MODE = 'true'
  process.env.ADMIN_EMAILS = ''
  prisma.session.findUnique.mockResolvedValue({
    userId: 'u1',
    expiresAt: new Date(Date.now() + 86_400_000),
  })
})
afterEach(() => {
  process.env = { ...ENV }
  jest.useRealTimers()
})

const payingUser = {
  email: 'paid@nexus.test',
  emailVerified: true,
  createdAt: new Date('2026-01-01'),
  subscriptions: [{ plan: 'pro', status: 'active' }],
  companyMembers: [],
}

describe('pre-launch access check', () => {
  it('remembers the answer, so repeat requests skip the extra database trips', async () => {
    prisma.user.findUnique.mockResolvedValue(payingUser)
    expect(await getSessionUserId()).toBe('u1')
    expect(await getSessionUserId()).toBe('u1')
    expect(await getSessionUserId()).toBe('u1')
    expect(prisma.user.findUnique).toHaveBeenCalledTimes(1)
    // The session itself is still checked every time (sign-outs work at once).
    expect(prisma.session.findUnique).toHaveBeenCalledTimes(3)
  })

  it('checks again after a minute, so changes show up', async () => {
    jest.useFakeTimers()
    prisma.user.findUnique.mockResolvedValue({ ...payingUser, subscriptions: [] })
    expect(await getSessionUserId()).toBeNull()
    prisma.user.findUnique.mockResolvedValue(payingUser)
    jest.advanceTimersByTime(61_000)
    expect(await getSessionUserId()).toBe('u1')
    expect(prisma.user.findUnique).toHaveBeenCalledTimes(2)
  })

  it('is not used when pre-launch mode is off', async () => {
    process.env.PRELAUNCH_MODE = 'false'
    expect(await getSessionUserId()).toBe('u1')
    expect(prisma.user.findUnique).not.toHaveBeenCalled()
  })
})
