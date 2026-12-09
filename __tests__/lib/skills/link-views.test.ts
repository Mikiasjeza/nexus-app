/**
 * @jest-environment node
 */

import { employerViewCounts, recordSkillLinkView } from '@/lib/skills/link-views'

jest.mock('@/lib/db', () => ({
  prisma: {
    skill: { findFirst: jest.fn() },
    companyMember: { findFirst: jest.fn() },
    skillLinkView: { create: jest.fn(), groupBy: jest.fn() },
  },
}))
jest.mock('@/lib/notifications', () => ({ notifyOnce: jest.fn() }))

const { prisma } = jest.requireMock('@/lib/db') as {
  prisma: {
    skill: { findFirst: jest.Mock }
    companyMember: { findFirst: jest.Mock }
    skillLinkView: { create: jest.Mock; groupBy: jest.Mock }
  }
}
const { notifyOnce } = jest.requireMock('@/lib/notifications') as { notifyOnce: jest.Mock }

const ID = '0123456789ab'

beforeEach(() => {
  jest.clearAllMocks()
  prisma.skill.findFirst.mockResolvedValue({ id: 'skill-1', name: 'Go', userId: 'owner' })
  prisma.companyMember.findFirst.mockResolvedValue(null)
})

describe('recordSkillLinkView', () => {
  it('ignores ids that have no public page', async () => {
    prisma.skill.findFirst.mockResolvedValue(null)
    expect(await recordSkillLinkView(ID, null)).toBe('not_found')
    expect(await recordSkillLinkView('not-an-id', null)).toBe('not_found')
    expect(prisma.skillLinkView.create).not.toHaveBeenCalled()
  })

  it('does not count the owner looking at their own page', async () => {
    expect(await recordSkillLinkView(ID, 'owner')).toBe('own')
    expect(prisma.skillLinkView.create).not.toHaveBeenCalled()
  })

  it('counts a signed-out visitor without a company and without a notification', async () => {
    expect(await recordSkillLinkView(ID, null)).toBe('recorded')
    expect(prisma.skillLinkView.create).toHaveBeenCalledWith({
      data: { skillId: 'skill-1', companyId: null },
    })
    expect(notifyOnce).not.toHaveBeenCalled()
  })

  it('records the company and notifies the candidate once a day', async () => {
    prisma.companyMember.findFirst.mockResolvedValue({
      companyId: 'co-1',
      company: { name: 'Acme', slug: 'acme' },
    })
    await recordSkillLinkView(ID, 'recruiter')
    expect(prisma.skillLinkView.create).toHaveBeenCalledWith({
      data: { skillId: 'skill-1', companyId: 'co-1' },
    })
    expect(notifyOnce).toHaveBeenCalledWith(
      'owner',
      expect.objectContaining({ type: 'skill_view', href: '/company/acme' }),
      24 * 60 * 60 * 1000
    )
  })

  it('never names a signed-in visitor who is not on a company team', async () => {
    expect(await recordSkillLinkView(ID, 'candidate-2')).toBe('recorded')
    expect(prisma.skillLinkView.create).toHaveBeenCalledWith({
      data: { skillId: 'skill-1', companyId: null },
    })
    expect(notifyOnce).not.toHaveBeenCalled()
  })

  it('stores no visitor identity', async () => {
    await recordSkillLinkView(ID, 'someone')
    const data = prisma.skillLinkView.create.mock.calls[0][0].data
    expect(Object.keys(data).sort()).toEqual(['companyId', 'skillId'])
  })
})

describe('employerViewCounts', () => {
  it('counts different companies per skill', async () => {
    prisma.skillLinkView.groupBy.mockResolvedValue([
      { skillId: 'a', companyId: 'c1' },
      { skillId: 'a', companyId: 'c2' },
      { skillId: 'b', companyId: 'c1' },
    ])
    const counts = await employerViewCounts(['a', 'b', 'c'])
    expect(counts.get('a')).toBe(2)
    expect(counts.get('b')).toBe(1)
    expect(counts.get('c')).toBeUndefined()
  })

  it('skips the query for no skills', async () => {
    expect((await employerViewCounts([])).size).toBe(0)
    expect(prisma.skillLinkView.groupBy).not.toHaveBeenCalled()
  })
})
