/**
 * @jest-environment node
 */

import { loadPublicSkill } from '@/lib/skills/public-page'

jest.mock('@/lib/db', () => ({ prisma: { skill: { findFirst: jest.fn() } } }))
jest.mock('@/lib/skills/verified-at', () => ({ fillMissingVerifiedAt: jest.fn() }))

const { prisma } = jest.requireMock('@/lib/db') as {
  prisma: { skill: { findFirst: jest.Mock } }
}
const { fillMissingVerifiedAt } = jest.requireMock('@/lib/skills/verified-at') as {
  fillMissingVerifiedAt: jest.Mock
}

beforeEach(() => jest.clearAllMocks())

describe('loadPublicSkill', () => {
  it('never queries for an id that is not a public id', async () => {
    expect(await loadPublicSkill('ckabc123internalid')).toBeNull()
    expect(prisma.skill.findFirst).not.toHaveBeenCalled()
  })

  it('only finds verified, public, published skills on public passports', async () => {
    prisma.skill.findFirst.mockResolvedValue(null)
    const before = Date.now()
    expect(await loadPublicSkill('0123456789AB')).toBeNull()
    const where = prisma.skill.findFirst.mock.calls[0][0].where
    // Verified within the last 12 months (block 6, lib/skills/expiry.ts).
    const since: Date = where.OR[1].verifiedAt.gt
    const yearAgo = new Date(before)
    yearAgo.setUTCMonth(yearAgo.getUTCMonth() - 12)
    expect(Math.abs(since.getTime() - yearAgo.getTime())).toBeLessThan(60_000)
    expect(where).toEqual({
      publicId: '0123456789ab',
      verified: true,
      OR: [{ verifiedAt: null }, { verifiedAt: { gt: since } }],
      visibility: 'public',
      status: 'published',
      user: { publicProfile: true },
    })
  })

  it('returns only the public facts, never evidence', async () => {
    prisma.skill.findFirst.mockResolvedValue({
      publicId: '0123456789ab',
      name: 'Python',
      level: 'advanced',
      verifiedAt: new Date('2026-12-01T00:00:00.000Z'),
      user: { name: 'Sample Person', shareableId: 'share123' },
    })
    const skill = await loadPublicSkill('0123456789ab')
    expect(skill).toEqual({
      publicId: '0123456789ab',
      skillName: 'Python',
      level: 'advanced',
      levelLabel: 'Advanced',
      verifiedAt: '2026-12-01T00:00:00.000Z',
      validUntil: '2027-12-01T00:00:00.000Z',
      holder: { name: 'Sample Person', shareableId: 'share123', allowSearchIndexing: false },
    })
    const select = prisma.skill.findFirst.mock.calls[0][0].select
    expect(select.evidence).toBeUndefined()
    expect(select.aiAnalyses).toBeUndefined()
    expect(select.user).toEqual({
      select: { name: true, shareableId: true, allowSearchIndexing: true },
    })
  })

  it('passes on the holder’s "Show in search engines" choice (decision 4)', async () => {
    prisma.skill.findFirst.mockResolvedValue({
      publicId: '0123456789ab',
      name: 'Python',
      level: 'advanced',
      verifiedAt: new Date('2026-12-01T00:00:00.000Z'),
      user: { name: 'Sample Person', shareableId: 'share123', allowSearchIndexing: true },
    })
    const skill = await loadPublicSkill('0123456789ab')
    expect(skill?.holder.allowSearchIndexing).toBe(true)
  })

  it('fills in a missing verified date from the last check (decision 12)', async () => {
    prisma.skill.findFirst.mockResolvedValue({
      id: 'skill-1',
      publicId: '0123456789ab',
      name: 'Python',
      level: 'beginner',
      verified: true,
      verifiedAt: null,
      updatedAt: new Date('2026-12-05T00:00:00.000Z'),
      user: { name: 'Sample Person', shareableId: 'share123' },
    })
    fillMissingVerifiedAt.mockResolvedValue(
      new Map([['skill-1', new Date('2026-12-04T00:00:00.000Z')]])
    )
    const skill = await loadPublicSkill('0123456789ab')
    expect(skill?.verifiedAt).toBe('2026-12-04T00:00:00.000Z')
    expect(skill?.validUntil).toBe('2027-12-04T00:00:00.000Z')
  })

  it('still shows the page without a date when the fill fails', async () => {
    jest.spyOn(console, 'error').mockImplementation(() => {})
    prisma.skill.findFirst.mockResolvedValue({
      id: 'skill-1',
      publicId: '0123456789ab',
      name: 'Python',
      level: 'beginner',
      verified: true,
      verifiedAt: null,
      updatedAt: new Date(),
      user: { name: 'Sample Person', shareableId: 'share123' },
    })
    fillMissingVerifiedAt.mockRejectedValue(new Error('db down'))
    const skill = await loadPublicSkill('0123456789ab')
    expect(skill?.verifiedAt).toBeNull()
    expect(skill?.validUntil).toBeNull()
  })
})
