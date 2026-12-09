/**
 * @jest-environment node
 */

import { verifySkill } from '@/lib/ai/verify-skill'

jest.mock('@/lib/db', () => {
  const prisma = {
    skill: { findFirst: jest.fn(), update: jest.fn() },
    aIAnalysis: { create: jest.fn() },
    verificationFollowUp: { updateMany: jest.fn(), create: jest.fn() },
    skillHistory: { create: jest.fn() },
    activity: { create: jest.fn() },
    oAuthConnection: { findUnique: jest.fn(async () => null) },
    $transaction: jest.fn(),
  }
  return { prisma }
})
jest.mock('@/lib/plan-usage', () => ({
  checkAiAnalysisQuota: jest.fn(async () => ({ allowed: true })),
}))
jest.mock('@/lib/ai/client', () => ({
  aiClient: {
    analyzeEvidence: jest.fn(async () => ({
      model: 'm',
      explanation: 'ok',
      suggestedLevel: 'advanced',
      improvements: [],
      tokensUsed: 1,
      cost: 0,
    })),
  },
}))
jest.mock('@/lib/ai/verification', () => ({
  decideVerification: jest.fn(() => ({ verified: true, confidenceScore: 0.9, reasons: [] })),
}))
jest.mock('@/lib/employer/alerts', () => ({ alertSavedCandidate: jest.fn(async () => 0) }))

const { prisma } = jest.requireMock('@/lib/db')
const { decideVerification } = jest.requireMock('@/lib/ai/verification')
const { alertSavedCandidate } = jest.requireMock('@/lib/employer/alerts')

const skill = (over: Record<string, unknown> = {}) => ({
  id: 's1',
  name: 'Go',
  level: 'advanced',
  category: 'Technical Skills',
  verified: false,
  visibility: 'public',
  status: 'published',
  evidence: [],
  ...over,
})
const evidence = [{ type: 'code' as const, content: 'package main' }]

beforeEach(() => {
  jest.clearAllMocks()
  prisma.$transaction.mockImplementation(async (fn: (tx: unknown) => unknown) => fn(prisma))
  prisma.aIAnalysis.create.mockResolvedValue({
    id: 'a1',
    confidenceScore: 0.9,
    explanation: 'ok',
    suggestedLevel: 'advanced',
    improvements: [],
    model: 'm',
    createdAt: new Date(),
  })
})

describe('verifySkill alerts teams that saved the person', () => {
  it('alerts when a public, published skill becomes verified', async () => {
    prisma.skill.findFirst.mockResolvedValue(skill())
    await verifySkill({ userId: 'u1', skillId: 's1', submittedEvidence: evidence })
    expect(alertSavedCandidate).toHaveBeenCalledWith('u1', {
      kind: 'skill_verified',
      skillName: 'Go',
    })
  })

  it('stays quiet for private skills, re-checks and failed checks', async () => {
    prisma.skill.findFirst.mockResolvedValueOnce(skill({ visibility: 'private' }))
    await verifySkill({ userId: 'u1', skillId: 's1', submittedEvidence: evidence })
    prisma.skill.findFirst.mockResolvedValueOnce(skill({ verified: true }))
    await verifySkill({ userId: 'u1', skillId: 's1', submittedEvidence: evidence })
    prisma.skill.findFirst.mockResolvedValueOnce(skill())
    decideVerification.mockReturnValueOnce({ verified: false, confidenceScore: 0.2, reasons: [] })
    await verifySkill({ userId: 'u1', skillId: 's1', submittedEvidence: evidence })
    expect(alertSavedCandidate).not.toHaveBeenCalled()
  })
})
