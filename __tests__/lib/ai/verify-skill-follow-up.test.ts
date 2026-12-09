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
    oAuthConnection: { findUnique: jest.fn() },
    $transaction: jest.fn(),
  }
  prisma.$transaction.mockImplementation((fn: (tx: unknown) => unknown) => fn(prisma))
  return { prisma }
})
jest.mock('@/lib/plan-usage', () => ({
  checkAiAnalysisQuota: jest.fn().mockResolvedValue({ allowed: true }),
}))
jest.mock('@/lib/integrations/github-evidence', () => ({ describeGitHubRepository: jest.fn() }))
jest.mock('@/lib/notifications', () => ({ notify: jest.fn() }))
jest.mock('@/lib/ai/client', () => ({ aiClient: { analyzeEvidence: jest.fn() } }))

const { prisma } = jest.requireMock('@/lib/db') as {
  prisma: {
    skill: { findFirst: jest.Mock; update: jest.Mock }
    aIAnalysis: { create: jest.Mock }
    verificationFollowUp: { updateMany: jest.Mock; create: jest.Mock }
    skillHistory: { create: jest.Mock }
    activity: { create: jest.Mock }
  }
}
const { aiClient } = jest.requireMock('@/lib/ai/client') as {
  aiClient: { analyzeEvidence: jest.Mock }
}
const { notify } = jest.requireMock('@/lib/notifications') as { notify: jest.Mock }

const CREATED = new Date('2026-12-09T12:00:00Z')
const baseResult = {
  confidenceScore: 0.9,
  explanation: 'Clear production code.',
  suggestedLevel: null,
  improvements: [],
  evidenceIsRelevant: true,
  manipulationAttempt: false,
  tokensUsed: 100,
  cost: 0.001,
  model: 'test-model',
}

function setup(verified: boolean, result: Record<string, unknown>) {
  prisma.skill.findFirst.mockResolvedValue({
    id: 's1',
    name: 'TypeScript',
    level: 'advanced',
    category: 'technical',
    verified,
    evidence: [],
  })
  aiClient.analyzeEvidence.mockResolvedValue({ ...baseResult, ...result })
  prisma.aIAnalysis.create.mockImplementation(({ data }) =>
    Promise.resolve({ id: 'a1', createdAt: CREATED, ...data })
  )
  prisma.verificationFollowUp.create.mockImplementation(({ data }) =>
    Promise.resolve({
      id: 'f1',
      status: 'pending',
      answers: null,
      score: null,
      explanation: null,
      answeredAt: null,
      ...data,
    })
  )
}

const run = () =>
  verifySkill({
    userId: 'u1',
    skillId: 's1',
    submittedEvidence: [{ type: 'code', content: 'export const x = 1' }],
  })

beforeEach(() => jest.clearAllMocks())

describe('verifySkill with follow-up questions', () => {
  it('holds the badge until the answers come in', async () => {
    setup(false, { followUpQuestions: ['Why did you type this as a const?'] })
    const outcome = await run()
    if (outcome.status !== 'assessed') throw new Error('expected assessed')
    expect(outcome.verified).toBe(false)
    expect(outcome.verifiedChanged).toBe(false)
    expect(outcome.followUp).toMatchObject({
      analysisId: 'a1',
      status: 'pending',
      questions: [{ id: 'q1', question: 'Why did you type this as a const?' }],
    })
    expect(prisma.skill.update).not.toHaveBeenCalled()
    expect(prisma.verificationFollowUp.create).toHaveBeenCalledWith({
      data: expect.objectContaining({
        analysisId: 'a1',
        skillId: 's1',
        userId: 'u1',
        expiresAt: new Date('2026-12-16T12:00:00Z'),
      }),
    })
    expect(notify).toHaveBeenCalledWith(
      ['u1'],
      expect.objectContaining({ type: 'skill_follow_up' })
    )
  })

  it('closes questions left from an earlier check', async () => {
    setup(false, { followUpQuestions: ['Why?  Explain the reducer.'] })
    await run()
    expect(prisma.verificationFollowUp.updateMany).toHaveBeenCalledWith({
      where: { skillId: 's1', status: 'pending' },
      data: { status: 'expired' },
    })
  })

  it('keeps an already verified skill verified (old date) while answers are pending', async () => {
    setup(true, { followUpQuestions: ['Which trade-off did you make in the cache?'] })
    const outcome = await run()
    if (outcome.status !== 'assessed') throw new Error('expected assessed')
    expect(outcome.verified).toBe(true)
    expect(prisma.skill.update).not.toHaveBeenCalled()
  })

  it('verifies at once when a passing reply has no questions', async () => {
    setup(false, { followUpQuestions: [] })
    const outcome = await run()
    if (outcome.status !== 'assessed') throw new Error('expected assessed')
    expect(outcome.verified).toBe(true)
    expect(outcome.followUp).toBeNull()
    expect(prisma.skill.update).toHaveBeenCalledWith({
      where: { id: 's1' },
      data: { verified: true, verifiedAt: CREATED },
    })
    expect(prisma.verificationFollowUp.create).not.toHaveBeenCalled()
  })

  it('writes no questions for a failing check, even if the model sent some', async () => {
    setup(true, { confidenceScore: 0.5, followUpQuestions: ['Why?  Tell me more.'] })
    const outcome = await run()
    if (outcome.status !== 'assessed') throw new Error('expected assessed')
    expect(outcome.verified).toBe(false)
    expect(outcome.followUp).toBeNull()
    expect(prisma.verificationFollowUp.create).not.toHaveBeenCalled()
    expect(prisma.skill.update).toHaveBeenCalledWith({
      where: { id: 's1' },
      data: { verified: false },
    })
  })
})
