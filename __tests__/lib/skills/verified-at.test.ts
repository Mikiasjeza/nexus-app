/**
 * @jest-environment node
 */

import { fillMissingVerifiedAt } from '@/lib/skills/verified-at'

jest.mock('@/lib/db', () => ({
  prisma: { aIAnalysis: { groupBy: jest.fn() }, skill: { updateMany: jest.fn() } },
}))

const { prisma } = jest.requireMock('@/lib/db') as {
  prisma: { aIAnalysis: { groupBy: jest.Mock }; skill: { updateMany: jest.Mock } }
}

beforeEach(() => jest.clearAllMocks())

const updated = new Date('2026-12-06T00:00:00.000Z')
const checked = new Date('2026-12-05T00:00:00.000Z')

describe('fillMissingVerifiedAt', () => {
  it('does nothing when every verified skill has a date', async () => {
    const filled = await fillMissingVerifiedAt([
      { id: 'a', verified: true, verifiedAt: checked, updatedAt: updated },
      { id: 'b', verified: false, verifiedAt: null, updatedAt: updated },
    ])
    expect(filled.size).toBe(0)
    expect(prisma.aIAnalysis.groupBy).not.toHaveBeenCalled()
  })

  it('uses the last AI check, else the last update, and saves only empty dates', async () => {
    prisma.aIAnalysis.groupBy.mockResolvedValue([{ skillId: 'a', _max: { createdAt: checked } }])
    const filled = await fillMissingVerifiedAt([
      { id: 'a', verified: true, verifiedAt: null, updatedAt: updated },
      { id: 'b', verified: true, verifiedAt: null, updatedAt: updated },
    ])
    expect(filled.get('a')).toEqual(checked)
    expect(filled.get('b')).toEqual(updated)
    expect(prisma.skill.updateMany).toHaveBeenCalledWith({
      where: { id: 'a', verifiedAt: null },
      data: { verifiedAt: checked, updatedAt: updated },
    })
    expect(prisma.skill.updateMany).toHaveBeenCalledTimes(2)
  })
})
