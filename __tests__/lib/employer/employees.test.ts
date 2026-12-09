/**
 * @jest-environment node
 */

import {
  cleanSkills,
  employeeInviteBlock,
  employerMaySee,
  inviteStatus,
  splitList,
  suggestedProgress,
} from '@/lib/employer/employees'
import { PLAN_INFO } from '@/lib/plans'

jest.mock('@/lib/db', () => ({
  prisma: { employeeInvite: { count: jest.fn() } },
}))
jest.mock('@/lib/billing/company', () => ({ companyPlan: jest.fn(async () => 'free') }))

const { prisma } = jest.requireMock('@/lib/db') as {
  prisma: { employeeInvite: { count: jest.Mock } }
}

describe('employee invite helpers', () => {
  it('splits pasted addresses on commas, spaces and new lines, without duplicates', () => {
    expect(splitList('A@x.com, b@x.com\nb@x.com; c@x.com  ')).toEqual([
      'a@x.com',
      'b@x.com',
      'c@x.com',
    ])
    expect(splitList(['X@y.com', 'x@y.com'])).toEqual(['x@y.com'])
    expect(splitList(undefined)).toEqual([])
  })

  it('keeps skill names readable, unique and at most ten', () => {
    expect(cleanSkills(' TypeScript ,typescript, Customer  research')).toEqual([
      'TypeScript',
      'Customer research',
    ])
    expect(cleanSkills(Array.from({ length: 15 }, (_, i) => `S${i}`))).toHaveLength(10)
  })

  it('tells waiting, accepted and expired invites apart', () => {
    const now = new Date('2026-12-09T00:00:00Z')
    expect(inviteStatus({ acceptedAt: null, expiresAt: new Date('2026-12-10') }, now)).toBe(
      'pending'
    )
    expect(inviteStatus({ acceptedAt: null, expiresAt: new Date('2026-12-08') }, now)).toBe(
      'expired'
    )
    expect(inviteStatus({ acceptedAt: now, expiresAt: new Date('2026-12-08') }, now)).toBe(
      'accepted'
    )
  })

  it('follows rule 5: only public, discoverable passports are visible', () => {
    expect(employerMaySee({ publicProfile: true, discoverableByEmployers: true })).toBe(true)
    expect(employerMaySee({ publicProfile: true, discoverableByEmployers: false })).toBe(false)
    expect(employerMaySee({ publicProfile: false, discoverableByEmployers: true })).toBe(false)
  })

  it('reports progress on suggested skills, ignoring case', () => {
    expect(
      suggestedProgress(
        ['React', 'SQL', 'Design'],
        [
          { name: 'react', verified: false },
          { name: 'React ', verified: true },
          { name: 'sql', verified: false },
        ]
      )
    ).toEqual([
      { name: 'React', state: 'verified' },
      { name: 'SQL', state: 'added' },
      { name: 'Design', state: 'missing' },
    ])
  })

  it("limits waiting invites to the plan's allowance", async () => {
    const limit = PLAN_INFO.free.limits.employeeInvites
    prisma.employeeInvite.count.mockResolvedValue(limit - 2)
    await expect(employeeInviteBlock('c1', 2)).resolves.toBeNull()
    const block = await employeeInviteBlock('c1', 3)
    expect(block).toContain(`${limit} employee invites`)
    expect(block).toContain('2 more')
  })
})
