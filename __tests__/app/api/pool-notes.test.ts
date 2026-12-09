/**
 * @jest-environment node
 */

import {
  PATCH as patchNote,
  DELETE as removeCandidate,
} from '@/app/api/employer/pools/[id]/candidates/[userId]/route'
import { GET as getPool } from '@/app/api/employer/pools/[id]/route'
import { GET as unsubscribe } from '@/app/api/email/unsubscribe/route'
import { PATCH as patchProfile } from '@/app/api/auth/profile/route'

jest.mock('@/lib/db', () => {
  const prisma = {
    companyMember: { findFirst: jest.fn() },
    talentPool: { findFirst: jest.fn(), update: jest.fn() },
    talentPoolCandidate: {
      findMany: jest.fn(),
      createMany: jest.fn(),
      upsert: jest.fn(),
      deleteMany: jest.fn(),
    },
    user: { findMany: jest.fn(), findUnique: jest.fn(), update: jest.fn() },
    emailPreference: { updateMany: jest.fn() },
    $transaction: jest.fn(),
  }
  return { prisma }
})
jest.mock('@/lib/auth/session', () => ({
  getSessionUserId: jest.fn(async () => 'me'),
  isGuestRequest: jest.fn(async () => false),
}))
jest.mock('@/lib/billing/entitlements', () => ({
  companyCan: jest.fn(async () => ({ allowed: true, plan: 'free' })),
  upgradeRequiredBody: (d: { reason: string }) => ({ error: d.reason, code: 'upgrade_required' }),
}))
jest.mock('@/lib/employer/alerts', () => ({ alertSavedCandidate: jest.fn(async () => 0) }))
jest.mock('@/lib/utils/rateLimit', () => ({ rateLimit: jest.fn(() => ({ allowed: true })) }))

const { prisma } = jest.requireMock('@/lib/db')
const { isGuestRequest } = jest.requireMock('@/lib/auth/session')
const { companyCan } = jest.requireMock('@/lib/billing/entitlements')
const { alertSavedCandidate } = jest.requireMock('@/lib/employer/alerts')

const req = (method: string, body?: unknown) =>
  new Request('http://x', { method, body: body === undefined ? undefined : JSON.stringify(body) })
const params = (id: string, userId: string) => ({ params: Promise.resolve({ id, userId }) })

beforeEach(() => {
  jest.clearAllMocks()
  prisma.$transaction.mockImplementation(async (fn: (tx: unknown) => unknown) => fn(prisma))
  prisma.companyMember.findFirst.mockResolvedValue({ companyId: 'c1', role: 'recruiter' })
  prisma.talentPool.findFirst.mockResolvedValue({ id: 'p1', candidateIds: ['u1'] })
})

describe('notes on a saved candidate', () => {
  it('saves a trimmed note', async () => {
    prisma.talentPoolCandidate.upsert.mockResolvedValue({
      userId: 'u1',
      note: 'Call back',
      updatedAt: new Date(),
    })
    const res = await patchNote(req('PATCH', { note: '  Call back ' }), params('p1', 'u1'))
    expect(res.status).toBe(200)
    expect(prisma.talentPoolCandidate.upsert).toHaveBeenCalledWith(
      expect.objectContaining({ update: { note: 'Call back' } })
    )
    expect(companyCan).toHaveBeenCalledWith('c1', 'talent_notes')
  })

  it('only lets owners, admins and recruiters write', async () => {
    prisma.companyMember.findFirst.mockResolvedValue({ companyId: 'c1', role: 'viewer' })
    expect((await patchNote(req('PATCH', { note: 'x' }), params('p1', 'u1'))).status).toBe(403)
    expect(prisma.talentPoolCandidate.upsert).not.toHaveBeenCalled()
  })

  it('answers 404 for another company’s pool or someone not in it', async () => {
    prisma.talentPool.findFirst.mockResolvedValueOnce(null)
    expect((await patchNote(req('PATCH', { note: 'x' }), params('p9', 'u1'))).status).toBe(404)
    expect((await patchNote(req('PATCH', { note: 'x' }), params('p1', 'u2'))).status).toBe(404)
    expect(prisma.talentPool.findFirst).toHaveBeenCalledWith(
      expect.objectContaining({ where: { id: 'p9', companyId: 'c1' } })
    )
  })

  it('refuses notes over 2,000 characters', async () => {
    const res = await patchNote(req('PATCH', { note: 'x'.repeat(2001) }), params('p1', 'u1'))
    expect(res.status).toBe(400)
  })

  it('is read-only for guests', async () => {
    isGuestRequest.mockResolvedValueOnce(true)
    expect((await patchNote(req('PATCH', { note: 'x' }), params('p1', 'u1'))).status).toBe(403)
  })

  it('honours the plan gate', async () => {
    companyCan.mockResolvedValueOnce({ allowed: false, reason: 'Notes: part of a higher plan.' })
    const res = await patchNote(req('PATCH', { note: 'x' }), params('p1', 'u1'))
    expect(res.status).toBe(403)
    expect((await res.json()).code).toBe('upgrade_required')
  })

  it('removes someone from the pool and its table', async () => {
    prisma.talentPool.update.mockResolvedValue({ id: 'p1', candidateIds: [] })
    const res = await removeCandidate(req('DELETE'), params('p1', 'u1'))
    expect(res.status).toBe(200)
    expect(prisma.talentPoolCandidate.deleteMany).toHaveBeenCalledWith({
      where: { poolId: 'p1', userId: 'u1' },
    })
  })
})

describe('reading a pool', () => {
  it('shows only employer-visible people, with notes, open-to-work and edit rights', async () => {
    prisma.talentPool.findFirst.mockResolvedValue({
      id: 'p1',
      name: 'Backend',
      candidateIds: ['u1', 'hidden'],
      createdAt: new Date(),
    })
    prisma.user.findMany.mockResolvedValue([
      { id: 'u1', name: 'Ada', openToWork: true, skills: [] },
    ])
    prisma.talentPoolCandidate.findMany.mockResolvedValue([
      { userId: 'u1', note: 'Strong', addedBy: 'me', createdAt: new Date(), updatedAt: new Date() },
      { userId: 'hidden', note: 'x', addedBy: null, createdAt: new Date(), updatedAt: new Date() },
    ])
    const res = await getPool(req('GET'), { params: Promise.resolve({ id: 'p1' }) })
    const body = await res.json()
    expect(prisma.user.findMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: expect.objectContaining({ publicProfile: true, discoverableByEmployers: true }),
      })
    )
    expect(body.candidates).toHaveLength(1)
    expect(body.candidates[0]).toMatchObject({ id: 'u1', note: 'Strong', openToWork: true })
    expect(body.canEditNotes).toBe(true)
  })
})

describe('one-click unsubscribe', () => {
  it('turns alert emails off with a valid link', async () => {
    prisma.emailPreference.updateMany.mockResolvedValue({ count: 1 })
    const res = await unsubscribe(
      new Request(`http://x/api/email/unsubscribe?list=alerts&token=${'a'.repeat(32)}`)
    )
    expect(res.status).toBe(200)
    expect(await res.text()).toContain('saved-candidate alert emails')
  })

  it('answers 400 for a bad link', async () => {
    prisma.emailPreference.updateMany.mockResolvedValue({ count: 0 })
    expect(
      (
        await unsubscribe(
          new Request(`http://x/api/email/unsubscribe?list=alerts&token=${'a'.repeat(32)}`)
        )
      ).status
    ).toBe(400)
    expect(
      (await unsubscribe(new Request('http://x/api/email/unsubscribe?list=spam&token=x'))).status
    ).toBe(400)
  })
})

describe('open to work', () => {
  const user = (openToWork: boolean) => ({
    id: 'me',
    email: 'e',
    name: 'n',
    publicProfile: true,
    shareableId: 's',
    emailVerified: true,
    onboardingComplete: true,
    discoverableByEmployers: true,
    openToWork,
    createdAt: new Date(),
  })

  it('alerts saved-by teams only when it goes from off to on', async () => {
    prisma.user.findUnique.mockResolvedValueOnce({ openToWork: false })
    prisma.user.update.mockResolvedValueOnce(user(true))
    const res = await patchProfile(req('PATCH', { openToWork: true }))
    expect(res.status).toBe(200)
    expect((await res.json()).openToWork).toBe(true)
    expect(alertSavedCandidate).toHaveBeenCalledWith('me', { kind: 'open_to_work' })

    alertSavedCandidate.mockClear()
    prisma.user.findUnique.mockResolvedValueOnce({ openToWork: true })
    prisma.user.update.mockResolvedValueOnce(user(true))
    await patchProfile(req('PATCH', { openToWork: true }))
    expect(alertSavedCandidate).not.toHaveBeenCalled()

    prisma.user.update.mockResolvedValueOnce(user(false))
    await patchProfile(req('PATCH', { openToWork: false }))
    expect(alertSavedCandidate).not.toHaveBeenCalled()
  })

  it('refuses anything but true or false', async () => {
    expect((await patchProfile(req('PATCH', { openToWork: 'yes' }))).status).toBe(400)
  })
})
