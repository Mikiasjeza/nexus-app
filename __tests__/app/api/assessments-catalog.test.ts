/**
 * @jest-environment node
 *
 * GET /api/assessments: the catalog with the signed-in person's attempts,
 * credentials and monthly allowance.
 */

import { GET } from '@/app/api/assessments/route'
import { roundTrips } from '@/test-utils/db-round-trips'

jest.mock('@/lib/auth/session', () => ({
  getSessionUserId: jest.fn(),
  isGuestRequest: jest.fn(async () => false),
}))
jest.mock('@/lib/assessments/catalog', () => ({
  ...jest.requireActual('@/lib/assessments/catalog'),
  isAvailable: async () => true,
}))
jest.mock('@/lib/assessments/engine', () => ({
  ...jest.requireActual('@/lib/assessments/engine'),
  usesExternalRunner: async () => false,
}))
jest.mock('@/lib/db', () => ({
  prisma: {
    assessmentAttempt: { findMany: jest.fn() },
    credential: { findMany: jest.fn() },
    subscription: { findUnique: jest.fn() },
    usagePeriod: { findUnique: jest.fn() },
  },
}))

type Mock = jest.Mock
const { prisma } = jest.requireMock('@/lib/db') as {
  prisma: Record<string, Record<string, Mock>>
}
const { getSessionUserId } = jest.requireMock('@/lib/auth/session') as {
  getSessionUserId: Mock
}

let db: ReturnType<typeof roundTrips>
beforeEach(() => {
  jest.clearAllMocks()
  db = roundTrips()
  getSessionUserId.mockImplementation(db.answers('session.findUnique', 'u1'))
  prisma.assessmentAttempt.findMany.mockImplementation(db.answers('assessmentAttempt.findMany', []))
  prisma.credential.findMany.mockImplementation(db.answers('credential.findMany', []))
  prisma.subscription.findUnique.mockImplementation(db.answers('subscription.findUnique', null))
  prisma.usagePeriod.findUnique.mockImplementation(
    db.answers('usagePeriod.findUnique', { formalUsed: 1 })
  )
})

describe('GET /api/assessments', () => {
  it('reads the history and the allowance at the same time', async () => {
    const res = await GET()
    const body = await res.json()
    expect(res.status).toBe(200)
    expect(body.signedIn).toBe(true)
    expect(body.personalError).toBeNull()
    expect(body.allowance).toMatchObject({ plan: 'free', used: 1 })
    expect(body.assessments.length).toBeGreaterThan(0)
    // session (1), then attempts, credentials, plan and usage together (1)
    expect(db.elapsed()).toBe(2)
  })

  it('still shows the allowance when the history is unavailable', async () => {
    jest.spyOn(console, 'error').mockImplementation(() => {})
    prisma.credential.findMany.mockImplementation(
      db.fails('credential.findMany', new Error('no table'))
    )
    const body = await (await GET()).json()
    expect(body.personalError).toBe('Your assessment history is unavailable right now.')
    expect(body.allowance).toMatchObject({ used: 1 })
  })

  it('still shows the history when the allowance is unavailable', async () => {
    jest.spyOn(console, 'error').mockImplementation(() => {})
    prisma.usagePeriod.findUnique.mockImplementation(
      db.fails('usagePeriod.findUnique', new Error('no table'))
    )
    const body = await (await GET()).json()
    expect(body.personalError).toBeNull()
    expect(body.allowance).toBeNull()
  })
})
