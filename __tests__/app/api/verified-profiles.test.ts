/**
 * @jest-environment node
 */

import { GET, POST } from '@/app/api/verified-profiles/route'
import { DELETE } from '@/app/api/verified-profiles/[id]/route'
import { POST as CHECK } from '@/app/api/verified-profiles/[id]/check/route'

jest.mock('@/lib/db', () => ({
  prisma: {
    verifiedProfile: {
      findMany: jest.fn(),
      findFirst: jest.fn(),
      create: jest.fn(),
      update: jest.fn(),
      deleteMany: jest.fn(),
    },
  },
}))
jest.mock('@/lib/auth/session', () => ({
  getSessionUserId: jest.fn(async () => 'me'),
  isGuestRequest: jest.fn(async () => false),
}))
jest.mock('@/lib/utils/rateLimit', () => ({ rateLimit: jest.fn(() => ({ allowed: true })) }))
jest.mock('@/lib/integrations/safe-fetch', () => {
  const actual = jest.requireActual('@/lib/integrations/safe-fetch')
  return { ...actual, fetchPublicPage: jest.fn() }
})

const { prisma } = jest.requireMock('@/lib/db') as {
  prisma: { verifiedProfile: Record<string, jest.Mock> }
}
const session = jest.requireMock('@/lib/auth/session') as {
  getSessionUserId: jest.Mock
  isGuestRequest: jest.Mock
}
const { fetchPublicPage } = jest.requireMock('@/lib/integrations/safe-fetch') as {
  fetchPublicPage: jest.Mock
}

const row = (overrides: Record<string, unknown> = {}) => ({
  id: 'p1',
  platform: 'dribbble',
  url: 'https://dribbble.com/jane',
  code: '3f9a1c2b',
  verifiedAt: null,
  checkedAt: null,
  ...overrides,
})
const post = (body: unknown) =>
  new Request('http://x', { method: 'POST', body: JSON.stringify(body) }) as never
const params = (id: string) => ({ params: Promise.resolve({ id }) })

describe('/api/verified-profiles', () => {
  beforeEach(() => {
    jest.clearAllMocks()
    session.getSessionUserId.mockResolvedValue('me')
    session.isGuestRequest.mockResolvedValue(false)
  })

  it('needs a signed-in person', async () => {
    session.getSessionUserId.mockResolvedValue(null)
    expect((await GET()).status).toBe(401)
    expect((await POST(post({ url: 'https://dribbble.com/jane' }))).status).toBe(401)
    expect((await CHECK(new Request('http://x'), params('p1'))).status).toBe(401)
    expect((await DELETE(new Request('http://x'), params('p1'))).status).toBe(401)
  })

  it('lets guest preview read nothing and change nothing', async () => {
    session.isGuestRequest.mockResolvedValue(true)
    expect(await (await GET()).json()).toEqual({ profiles: [] })
    expect((await POST(post({ url: 'https://dribbble.com/jane' }))).status).toBe(403)
    expect((await CHECK(new Request('http://x'), params('p1'))).status).toBe(403)
    expect((await DELETE(new Request('http://x'), params('p1'))).status).toBe(403)
    expect(prisma.verifiedProfile.create).not.toHaveBeenCalled()
  })

  it('adds a profile with a code and never returns the raw code field', async () => {
    prisma.verifiedProfile.findMany.mockResolvedValue([])
    prisma.verifiedProfile.create.mockImplementation(async ({ data }) => row(data))
    const response = await POST(post({ url: 'dribbble.com/jane/' }))
    expect(response.status).toBe(201)
    const { profile } = await response.json()
    expect(profile.url).toBe('https://dribbble.com/jane')
    expect(profile.token).toMatch(/^nexus:[a-f0-9]{8}$/)
    expect(profile).not.toHaveProperty('code')
    expect(prisma.verifiedProfile.create.mock.calls[0][0].data.userId).toBe('me')
  })

  it('refuses non-profile links, duplicates and more than ten', async () => {
    expect((await POST(post({ url: 'https://dribbble.com/shots/1' }))).status).toBe(400)
    expect((await POST(post({ url: 'https://192.168.0.1/' }))).status).toBe(400)
    prisma.verifiedProfile.findMany.mockResolvedValue([{ url: 'https://dribbble.com/jane' }])
    expect((await POST(post({ url: 'https://dribbble.com/jane' }))).status).toBe(409)
    prisma.verifiedProfile.findMany.mockResolvedValue(
      Array.from({ length: 10 }, (_, i) => ({ url: `https://x${i}.example.com` }))
    )
    expect((await POST(post({ url: 'https://dribbble.com/jane' }))).status).toBe(400)
  })

  it("confirms only the person's own profile, and only when the code is there", async () => {
    prisma.verifiedProfile.findFirst.mockResolvedValue(null)
    expect((await CHECK(new Request('http://x'), params('other'))).status).toBe(404)
    expect(prisma.verifiedProfile.findFirst.mock.calls[0][0].where).toEqual({
      id: 'other',
      userId: 'me',
    })

    prisma.verifiedProfile.findFirst.mockResolvedValue(row())
    prisma.verifiedProfile.update.mockImplementation(async ({ data }) => row(data))
    fetchPublicPage.mockResolvedValue({
      url: '',
      status: 200,
      contentType: 'text/html',
      body: 'bio',
      truncated: false,
    })
    let body = await (await CHECK(new Request('http://x'), params('p1'))).json()
    expect(body.result).toBe('missing')
    expect(prisma.verifiedProfile.update.mock.calls[0][0].data.verifiedAt).toBeUndefined()

    fetchPublicPage.mockResolvedValue({
      url: '',
      status: 200,
      contentType: 'text/html',
      body: 'bio nexus:3f9a1c2b',
      truncated: false,
    })
    body = await (await CHECK(new Request('http://x'), params('p1'))).json()
    expect(body.result).toBe('found')
    expect(body.profile.verifiedAt).not.toBeNull()
  })

  it("deletes only the person's own profile", async () => {
    prisma.verifiedProfile.deleteMany.mockResolvedValue({ count: 0 })
    expect((await DELETE(new Request('http://x'), params('other'))).status).toBe(404)
    expect(prisma.verifiedProfile.deleteMany.mock.calls[0][0].where).toEqual({
      id: 'other',
      userId: 'me',
    })
  })
})
