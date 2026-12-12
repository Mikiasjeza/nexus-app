/**
 * @jest-environment node
 *
 * "Show in search engines" (feature plan decision 4, decided 12 December 2026):
 * the Settings switch is saved through the profile API, and a public passport
 * (/share/{id}) is listed only when its owner turned it on and Nexus is open.
 */

import { PATCH as patchProfile } from '@/app/api/auth/profile/route'
import { generateMetadata as passportMetadata } from '@/app/share/[id]/layout'

jest.mock('@/lib/db', () => ({
  prisma: { user: { findUnique: jest.fn(), update: jest.fn() } },
}))
jest.mock('@/lib/auth/session', () => ({ getSessionUserId: jest.fn(async () => 'me') }))
jest.mock('@/lib/employer/alerts', () => ({ alertSavedCandidate: jest.fn(async () => 0) }))

const { prisma } = jest.requireMock('@/lib/db') as {
  prisma: { user: { findUnique: jest.Mock; update: jest.Mock } }
}

const ENV = { ...process.env }
beforeEach(() => {
  jest.clearAllMocks()
  delete process.env.PRELAUNCH_MODE
})
afterEach(() => {
  process.env = { ...ENV }
})

const patch = (body: unknown) =>
  patchProfile(new Request('http://x', { method: 'PATCH', body: JSON.stringify(body) }))

describe('the Settings switch', () => {
  it('saves true or false and sends it back', async () => {
    prisma.user.update.mockImplementation(async ({ data }) => ({
      id: 'me',
      email: 'e',
      name: 'n',
      publicProfile: true,
      shareableId: 's',
      emailVerified: true,
      onboardingComplete: true,
      discoverableByEmployers: false,
      openToWork: false,
      allowSearchIndexing: data.allowSearchIndexing,
      createdAt: new Date(),
    }))
    for (const value of [true, false]) {
      const res = await patch({ allowSearchIndexing: value })
      expect(res.status).toBe(200)
      expect((await res.json()).allowSearchIndexing).toBe(value)
      expect(prisma.user.update).toHaveBeenLastCalledWith({
        where: { id: 'me' },
        data: { allowSearchIndexing: value },
      })
    }
  })

  it('refuses anything but true or false, and saves nothing', async () => {
    const res = await patch({ allowSearchIndexing: 'yes' })
    expect(res.status).toBe(400)
    expect((await res.json()).error).toBe('allowSearchIndexing must be true or false')
    expect(prisma.user.update).not.toHaveBeenCalled()
  })
})

describe('/share/{id} for search engines', () => {
  const robots = async (id = 'share123') =>
    (await passportMetadata({ params: Promise.resolve({ id }) })).robots

  it('is listed when its owner is public and opted in', async () => {
    prisma.user.findUnique.mockResolvedValue({ publicProfile: true, allowSearchIndexing: true })
    expect(await robots()).toEqual({ index: true, follow: true })
    expect(prisma.user.findUnique).toHaveBeenCalledWith({
      where: { shareableId: 'share123' },
      select: { publicProfile: true, allowSearchIndexing: true },
    })
  })

  it.each([
    ['the owner did not opt in', { publicProfile: true, allowSearchIndexing: false }],
    ['the profile is private', { publicProfile: false, allowSearchIndexing: true }],
    ['there is no such passport', null],
  ])('stays unlisted when %s', async (_case, owner) => {
    prisma.user.findUnique.mockResolvedValue(owner)
    expect(await robots()).toEqual({ index: false, follow: false })
  })

  it('stays unlisted when the lookup fails', async () => {
    jest.spyOn(console, 'error').mockImplementation(() => {})
    prisma.user.findUnique.mockRejectedValue(new Error('db down'))
    expect(await robots()).toEqual({ index: false, follow: false })
  })

  it('lists no passport before launch, without a lookup', async () => {
    process.env.PRELAUNCH_MODE = 'true'
    prisma.user.findUnique.mockResolvedValue({ publicProfile: true, allowSearchIndexing: true })
    expect(await robots()).toEqual({ index: false, follow: false })
    expect(prisma.user.findUnique).not.toHaveBeenCalled()
  })
})
