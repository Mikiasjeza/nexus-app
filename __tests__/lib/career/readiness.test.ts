/**
 * @jest-environment node
 *
 * Career Readiness loads on every dashboard visit (/api/career/readiness).
 */

import { careerReadiness } from '@/lib/career/readiness'
import { roundTrips } from '@/test-utils/db-round-trips'

jest.mock('@/lib/ai/client', () => ({ aiClient: {} }))
jest.mock('@/lib/db', () => ({
  prisma: {
    careerProfile: { findUnique: jest.fn() },
    skill: { findMany: jest.fn() },
    educationRecord: { findMany: jest.fn() },
    workExperience: { findMany: jest.fn(), findFirst: jest.fn() },
    certificationRecord: { findMany: jest.fn() },
    credential: { findMany: jest.fn() },
    externalJob: { findMany: jest.fn() },
    jobListing: { findMany: jest.fn() },
    jobFeedback: { findMany: jest.fn() },
  },
}))

type Mock = jest.Mock
const { prisma } = jest.requireMock('@/lib/db') as {
  prisma: Record<string, Record<string, Mock>>
}

const careerProfile = {
  targetCareer: 'Data Analyst',
  desiredTitles: ['Analyst'],
  interests: ['Data'],
  yearsExperience: 2,
  locations: [],
  workArrangements: [],
  jobTypes: [],
  experienceLevels: [],
  willingToRelocate: null,
  salaryMin: null,
  currentlyStudent: false,
}

let db: ReturnType<typeof roundTrips>
beforeEach(() => {
  jest.clearAllMocks()
  db = roundTrips()
  const answer = (query: string, value: unknown) => {
    const [model, method] = query.split('.')
    prisma[model][method].mockImplementation(db.answers(query, value))
  }
  answer('careerProfile.findUnique', careerProfile)
  answer('skill.findMany', [
    { name: 'SQL', verified: true },
    { name: 'Excel', verified: false },
  ])
  answer('educationRecord.findMany', [
    { level: 'bachelors', status: 'completed', fieldOfStudy: 'Economics' },
  ])
  answer('workExperience.findMany', [
    {
      startDate: new Date('2023-01-01'),
      endDate: null,
      current: true,
      employmentType: 'full_time',
    },
  ])
  answer('workExperience.findFirst', { title: 'Analyst', employer: 'Globex' })
  answer('certificationRecord.findMany', [])
  answer('credential.findMany', [{ assessmentSlug: 'sql', skillName: 'SQL' }])
  answer('externalJob.findMany', [])
  answer('jobListing.findMany', [
    {
      id: 'job1',
      title: 'Data Analyst',
      location: 'Remote',
      type: 'full-time',
      skills: ['SQL', 'Excel'],
      createdAt: new Date('2026-12-01T00:00:00Z'),
      company: { name: 'Acme' },
    },
  ])
  answer('jobFeedback.findMany', [])
})

describe('careerReadiness', () => {
  it('reads the profile once, with the latest job alongside it', async () => {
    const readiness = await careerReadiness('u1')

    expect(readiness).toMatchObject({
      target: 'Data Analyst',
      role: { id: 'data-analyst', title: 'Data Analyst' },
      demonstrated: ['SQL'],
      selfReported: ['Excel'],
      experience: { latest: 'Analyst at Globex' },
      jobs: [{ ref: 'nexus:job1', title: 'Data Analyst', company: 'Acme' }],
    })
    expect(readiness.missing).toContain('Statistics')
    const first = {
      roundTrips: db.elapsed(),
      profileReads: db.count('careerProfile.findUnique'),
      skillReads: db.count('skill.findMany'),
    }

    // Open jobs stay in memory for five minutes, so the next visit skips them.
    const before = db.elapsed()
    await careerReadiness('u1')

    expect({ first, nextVisitRoundTrips: db.elapsed() - before }).toEqual({
      // The profile and the latest job (1), then the open jobs (2: listings
      // and their companies) alongside the ones the person hid (1).
      first: { roundTrips: 3, profileReads: 1, skillReads: 1 },
      nextVisitRoundTrips: 2,
    })
  })

  it('skips the job matches when no target career is set', async () => {
    prisma.careerProfile.findUnique.mockImplementation(
      db.answers('careerProfile.findUnique', {
        ...careerProfile,
        targetCareer: null,
        desiredTitles: [],
      })
    )
    const readiness = await careerReadiness('u1')
    expect(readiness.target).toBeNull()
    expect(readiness.jobs).toEqual([])
    expect(readiness.nextSteps[0]).toMatch(/Set a target career/)
    expect(db.count('jobFeedback.findMany')).toBe(0)
    expect(db.elapsed()).toBe(1)
  })
})
