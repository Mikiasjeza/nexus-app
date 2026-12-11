/**
 * @jest-environment node
 *
 * Database round trips on the path every signed-in request takes: the
 * session, the pre-launch access check, and the header's /api/auth/session.
 */

import { clearPrelaunchAccessCache, getSessionUserId, hasPrelaunchAccess } from '@/lib/auth/session'
import { GET as sessionGet } from '@/app/api/auth/session/route'
import { roundTrips } from '@/test-utils/db-round-trips'

jest.mock('next/headers', () => ({
  cookies: async () => ({
    get: (name: string) => (name === 'nexus_session' ? { value: 'token' } : undefined),
  }),
}))
jest.mock('@sentry/nextjs', () => ({ logger: { error: jest.fn() } }))
jest.mock('@/lib/config/env', () => {
  const actual = jest.requireActual('@/lib/config/env')
  return { ...actual, env: { ...actual.env, isGuestMode: false } }
})
jest.mock('@/lib/auth/email-verification', () => ({ emailDeliveryConfigured: () => false }))
jest.mock('@/lib/db', () => ({
  prisma: {
    session: { findUnique: jest.fn() },
    user: { findUnique: jest.fn() },
    subscription: { findMany: jest.fn() },
    companyMember: { findFirst: jest.fn() },
  },
}))

const { prisma } = jest.requireMock('@/lib/db') as {
  prisma: {
    session: { findUnique: jest.Mock }
    user: { findUnique: jest.Mock }
    subscription: { findMany: jest.Mock }
    companyMember: { findFirst: jest.Mock }
  }
}

const ENV = { ...process.env }
let db: ReturnType<typeof roundTrips>

beforeEach(() => {
  jest.clearAllMocks()
  clearPrelaunchAccessCache()
  process.env.ADMIN_EMAILS = ''
  delete process.env.PRELAUNCH_ALLOWLIST
  db = roundTrips()
  prisma.session.findUnique.mockImplementation(
    db.answers('session.findUnique', {
      userId: 'u1',
      expiresAt: new Date(Date.now() + 86_400_000),
    })
  )
})
afterEach(() => {
  process.env = { ...ENV }
})

/** A member of a company on a live Business plan, and nothing paid personally. */
const companyPayer = {
  email: 'member@nexus.test',
  emailVerified: true,
  createdAt: new Date('2026-01-01'),
  // Read only by the nested query the access check used to make.
  subscriptions: [],
  companyMembers: [{ company: { subscriptions: [{ plan: 'business', status: 'active' }] } }],
}

describe('pre-launch access check', () => {
  beforeEach(() => {
    prisma.user.findUnique.mockImplementation(db.answers('user.findUnique', companyPayer))
    prisma.subscription.findMany.mockImplementation(
      db.answers('subscription.findMany', [{ plan: 'business', status: 'active' }])
    )
  })

  it('takes one round trip: the account and its subscriptions are read together', async () => {
    expect(await hasPrelaunchAccess('u1')).toBe(true)
    expect(db.elapsed()).toBe(1)
  })

  it('reads personal and company subscriptions in one query', async () => {
    await hasPrelaunchAccess('u1')
    expect(prisma.subscription.findMany).toHaveBeenCalledWith({
      where: { OR: [{ userId: 'u1' }, { company: { members: { some: { userId: 'u1' } } } }] },
      select: { plan: true, status: true },
    })
  })

  it('signs a member of a paying company in with two round trips in all', async () => {
    process.env.PRELAUNCH_MODE = 'true'
    expect(await getSessionUserId()).toBe('u1')
    expect(db.elapsed()).toBe(2) // the session, then the access check
  })

  it('answers no for an account that no longer exists, even if the subscriptions fail', async () => {
    prisma.user.findUnique.mockImplementation(db.answers('user.findUnique', null))
    prisma.subscription.findMany.mockImplementation(
      db.fails('subscription.findMany', new Error('db down'))
    )
    expect(await hasPrelaunchAccess('u1')).toBe(false)
  })
})

describe('GET /api/auth/session', () => {
  const user = {
    id: 'u1',
    email: 'member@nexus.test',
    name: 'Member',
    avatar: null,
    bio: null,
    publicProfile: false,
    shareableId: 'share-u1',
    customSlug: null,
    emailVerified: true,
    onboardingComplete: true,
    discoverableByEmployers: false,
    openToWork: false,
    twoFactorEnabledAt: null,
    createdAt: new Date('2026-01-01T00:00:00.000Z'),
  }
  const membership = { role: 'owner', company: { id: 'c1', name: 'Acme', slug: 'acme' } }

  beforeEach(() => {
    prisma.user.findUnique.mockImplementation(db.answers('user.findUnique', user))
    prisma.companyMember.findFirst.mockImplementation(
      db.answers('companyMember.findFirst', membership)
    )
  })

  it('looks up the account and its company at the same time', async () => {
    const res = await sessionGet()
    expect(await res.json()).toEqual({
      user: expect.objectContaining({
        id: 'u1',
        accountType: 'employer',
        company: { id: 'c1', name: 'Acme', slug: 'acme', role: 'owner' },
      }),
    })
    // session, then the account (1) alongside the membership and its company (2)
    expect(db.elapsed()).toBe(3)
  })

  it('still answers signed out when the account is gone, whatever the company lookup does', async () => {
    prisma.user.findUnique.mockImplementation(db.answers('user.findUnique', null))
    prisma.companyMember.findFirst.mockImplementation(
      db.fails('companyMember.findFirst', new Error('db down'))
    )
    const res = await sessionGet()
    expect(res.status).toBe(200)
    expect(await res.json()).toEqual({ user: null })
  })

  it('answers signed out when the company lookup fails, as before', async () => {
    jest.spyOn(console, 'error').mockImplementation(() => {})
    prisma.companyMember.findFirst.mockImplementation(
      db.fails('companyMember.findFirst', new Error('db down'))
    )
    const res = await sessionGet()
    expect(res.status).toBe(200)
    expect(await res.json()).toEqual({ user: null })
  })
})
