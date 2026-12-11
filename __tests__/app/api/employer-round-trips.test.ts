/**
 * @jest-environment node
 *
 * Database round trips on the employer pages: a job's applicants and the
 * talent pool list. Also which membership membershipRole picks, which the
 * applicants route and the employer evidence view on /v/{id} both rely on.
 */

import { GET as applicantsGet } from '@/app/api/employer/jobs/[id]/applicants/route'
import { GET as poolsGet } from '@/app/api/employer/pools/route'
import { membershipRole } from '@/lib/employer/access'
import { roundTrips, type QueryArgs } from '@/test-utils/db-round-trips'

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
type Membership = typeof membership

/**
 * companyMember.findFirst over a small table, the way Postgres answers it: the
 * rows whose fields equal the where, sorted by createdAt when asked, and in
 * table order otherwise (with no ORDER BY, Postgres promises no order).
 */
const findFirstIn = (table: Membership[]) => (args: QueryArgs) => {
  const { where = {}, orderBy = {} } = args as {
    where?: Record<string, unknown>
    orderBy?: Record<string, 'asc' | 'desc'>
  }
  const rows = table.filter((row) =>
    Object.entries(where).every(([field, value]) => row[field as keyof Membership] === value)
  )
  for (const [field, direction] of Object.entries(orderBy)) {
    if (field !== 'createdAt') throw new Error(`This table sorts only by createdAt, not ${field}`)
    const sign = direction === 'desc' ? -1 : 1
    rows.sort((a, b) => sign * (a.createdAt.getTime() - b.createdAt.getTime()))
  }
  return rows[0] ?? null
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

  it('checks someone in two companies against the one they joined first', async () => {
    // Newest first, with someone else's older membership in between.
    answer(
      'companyMember.findFirst',
      findFirstIn([
        {
          ...membership,
          id: 'm2',
          role: 'viewer',
          companyId: 'c2',
          createdAt: new Date('2026-06-01'),
        },
        {
          ...membership,
          id: 'm0',
          userId: 'someone-else',
          role: 'owner',
          companyId: 'c3',
          createdAt: new Date('2025-01-01'),
        },
        membership, // joined c1 on 2026-01-01; job j1 is c1's
      ])
    )
    const res = await applicantsGet(request, params('j1'))
    expect(res.status).toBe(200)
    expect(await res.json()).toMatchObject({ job: { id: 'j1' }, role: 'recruiter' })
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

describe('membershipRole', () => {
  it("asks for the person's own memberships, oldest first, without the company", async () => {
    expect(await membershipRole('me')).toMatchObject({ role: 'recruiter', companyId: 'c1' })
    expect(prisma.companyMember.findFirst).toHaveBeenCalledTimes(1)
    expect(prisma.companyMember.findFirst).toHaveBeenCalledWith({
      where: { userId: 'me' },
      orderBy: { createdAt: 'asc' },
      select: { id: true, role: true, companyId: true },
    })
  })
})
