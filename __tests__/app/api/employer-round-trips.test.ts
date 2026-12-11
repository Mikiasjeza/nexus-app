/**
 * @jest-environment node
 *
 * Database round trips on the employer pages: a job's applicants and the
 * talent pool list.
 */

import { GET as applicantsGet } from '@/app/api/employer/jobs/[id]/applicants/route'
import { GET as poolsGet } from '@/app/api/employer/pools/route'
import { roundTrips } from '@/test-utils/db-round-trips'

jest.mock('@/lib/auth/session', () => ({
  getSessionUserId: jest.fn(),
  isGuestRequest: jest.fn(async () => false),
}))
jest.mock('@/lib/db', () => ({
  prisma: {
    companyMember: { findFirst: jest.fn() },
    jobListing: { findUnique: jest.fn() },
    jobApplication: { findMany: jest.fn() },
    talentPool: { findMany: jest.fn() },
    user: { findMany: jest.fn() },
  },
}))

type Mock = jest.Mock
const { prisma } = jest.requireMock('@/lib/db') as {
  prisma: Record<string, Record<string, Mock>>
}
const { getSessionUserId } = jest.requireMock('@/lib/auth/session') as {
  getSessionUserId: Mock
}

/** What the membership row holds; the company is there in case a query asks for it. */
const membership = {
  id: 'm1',
  userId: 'me',
  role: 'recruiter',
  companyId: 'c1',
  createdAt: new Date('2026-01-01'),
  company: { id: 'c1', name: 'Acme', slug: 'acme' },
}

let db: ReturnType<typeof roundTrips>
const answer = (query: string, value: unknown) => {
  const [model, method] = query.split('.')
  prisma[model][method].mockImplementation(db.answers(query, value))
}

beforeEach(() => {
  jest.clearAllMocks()
  db = roundTrips()
  getSessionUserId.mockImplementation(db.answers('session.findUnique', 'me'))
  answer('companyMember.findFirst', membership)
})

describe('GET /api/employer/jobs/{id}/applicants', () => {
  const params = (id: string) => ({ params: Promise.resolve({ id }) })
  const request = new Request('http://x')

  beforeEach(() => {
    answer('jobListing.findUnique', {
      id: 'j1',
      title: 'Data Analyst',
      status: 'active',
      skills: ['SQL'],
      companyId: 'c1',
    })
    answer('jobApplication.findMany', [
      {
        id: 'a1',
        status: 'submitted',
        message: 'Keen!',
        createdAt: new Date('2026-12-01T00:00:00Z'),
        user: {
          id: 'cand1',
          name: 'Candidate',
          email: 'cand@example.com',
          shareableId: 'share1',
          skills: [
            { name: 'SQL', verified: true, level: 'advanced' },
            { name: 'Excel', verified: false, level: 'beginner' },
          ],
        },
      },
    ])
  })

  it('checks the membership and the job together', async () => {
    const res = await applicantsGet(request, params('j1'))
    expect(res.status).toBe(200)
    expect(await res.json()).toMatchObject({
      job: { id: 'j1', title: 'Data Analyst' },
      role: 'recruiter',
      applicants: [{ candidateId: 'cand1', verifiedSkills: ['SQL'], skillCount: 2 }],
    })
    // session (1); membership and job together (1); applications, people, skills (3)
    expect(db.elapsed()).toBe(5)
    expect(prisma.companyMember.findFirst.mock.calls[0][0].select.company).toBeUndefined()
  })

  it("answers not found for another company's job, without reading applications", async () => {
    answer('jobListing.findUnique', { id: 'j1', companyId: 'other', status: 'active', skills: [] })
    expect((await applicantsGet(request, params('j1'))).status).toBe(404)
    expect(prisma.jobApplication.findMany).not.toHaveBeenCalled()
  })

  it('answers not found for someone without a company', async () => {
    answer('companyMember.findFirst', null)
    expect((await applicantsGet(request, params('j1'))).status).toBe(404)
    expect(prisma.jobApplication.findMany).not.toHaveBeenCalled()
  })
})

describe('GET /api/employer/pools', () => {
  beforeEach(() => {
    answer('talentPool.findMany', [
      {
        id: 'p1',
        name: 'Analysts',
        candidateIds: ['a', 'b'],
        createdAt: new Date('2026-12-01T00:00:00Z'),
      },
    ])
    answer('user.findMany', [{ id: 'a' }])
  })

  it('reads only the membership row, not the whole company', async () => {
    const res = await poolsGet()
    expect(await res.json()).toEqual({
      pools: [
        { id: 'p1', name: 'Analysts', candidateCount: 1, createdAt: '2026-12-01T00:00:00.000Z' },
      ],
    })
    // session, membership, pools, still-visible candidates: one after another
    expect(db.elapsed()).toBe(4)
  })

  it('is for employers only', async () => {
    answer('companyMember.findFirst', null)
    expect((await poolsGet()).status).toBe(403)
    expect(prisma.talentPool.findMany).not.toHaveBeenCalled()
  })
})
