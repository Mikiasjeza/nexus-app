/**
 * @jest-environment node
 */

import { verifySkill } from '@/lib/ai/verify-skill'

jest.mock('@/lib/db', () => ({
  prisma: {
    skill: { findFirst: jest.fn() },
    oAuthConnection: { findUnique: jest.fn() },
    verifiedProfile: { findMany: jest.fn() },
    $transaction: jest.fn(async (fn: (tx: unknown) => unknown) =>
      fn({
        aIAnalysis: {
          create: jest.fn(async ({ data }) => ({ ...data, id: 'a1', createdAt: new Date() })),
        },
        verificationFollowUp: { updateMany: jest.fn(), create: jest.fn() },
        skill: { update: jest.fn() },
        skillHistory: { create: jest.fn() },
        activity: { create: jest.fn() },
      })
    ),
  },
}))
jest.mock('@/lib/plan-usage', () => ({
  checkAiAnalysisQuota: jest.fn(async () => ({ allowed: true })),
}))
jest.mock('@/lib/ai/client', () => ({ aiClient: { analyzeEvidence: jest.fn() } }))
jest.mock('@/lib/integrations/github-evidence', () => ({
  describeGitHubRepository: jest.fn(async () => ({
    authorship: 'Authorship: confirmed.',
    details: 'GitHub repository a/b',
  })),
}))
jest.mock('@/lib/integrations/link-evidence', () => {
  const actual = jest.requireActual('@/lib/integrations/link-evidence')
  return {
    ...actual,
    describeLink: jest.fn(async () => ({
      ownership: 'Ownership: confirmed. (test)',
      details: 'Dribbble page https://dribbble.com/jane',
    })),
  }
})

const { prisma } = jest.requireMock('@/lib/db') as {
  prisma: {
    skill: { findFirst: jest.Mock }
    oAuthConnection: { findUnique: jest.Mock }
    verifiedProfile: { findMany: jest.Mock }
  }
}
const { aiClient } = jest.requireMock('@/lib/ai/client') as {
  aiClient: { analyzeEvidence: jest.Mock }
}
const { describeLink } = jest.requireMock('@/lib/integrations/link-evidence') as {
  describeLink: jest.Mock
}

const link = (url: string, description = 'my work') => ({
  type: 'link',
  url,
  fileUrl: null,
  fileName: null,
  mimeType: null,
  description,
})

describe('verifySkill with design, data and writing links', () => {
  beforeEach(() => {
    jest.clearAllMocks()
    prisma.oAuthConnection.findUnique.mockResolvedValue(null)
    prisma.verifiedProfile.findMany.mockResolvedValue([
      { platform: 'dribbble', url: 'https://dribbble.com/jane', verifiedAt: new Date() },
    ])
    aiClient.analyzeEvidence.mockResolvedValue({
      confidenceScore: 0.5,
      explanation: 'ok',
      suggestedLevel: null,
      improvements: [],
      evidenceIsRelevant: true,
      manipulationAttempt: false,
      model: 'test',
      tokensUsed: 1,
      cost: 0,
    })
  })

  it('reads the link, keeps the note and adds the ownership platform check', async () => {
    prisma.skill.findFirst.mockResolvedValue({
      id: 's1',
      name: 'UI Design',
      category: 'Creative Skills',
      level: 'advanced',
      verified: false,
      evidence: [link('https://dribbble.com/jane'), link('https://github.com/a/b')],
    })
    await verifySkill({ userId: 'me', skillId: 's1' })

    expect(prisma.verifiedProfile.findMany.mock.calls[0][0].where).toEqual({
      userId: 'me',
      verifiedAt: { not: null },
    })
    const evidence = aiClient.analyzeEvidence.mock.calls[0][3]
    const dribbble = evidence.find(
      (e: { metadata?: { url?: string } }) => e.metadata?.url === 'https://dribbble.com/jane'
    )
    expect(dribbble.platformCheck).toBe('Ownership: confirmed. (test)')
    expect(dribbble.content).toContain("Submitter's note: my work")
    expect(dribbble.content).toContain('Dribbble page')
    // GitHub links keep their own reader and are not read twice.
    const github = evidence.find(
      (e: { metadata?: { url?: string } }) => e.metadata?.url === 'https://github.com/a/b'
    )
    expect(github.platformCheck).toBe('Authorship: confirmed.')
    expect(describeLink).toHaveBeenCalledTimes(1)
  })

  it('reads at most three links per check and skips the lookup when there are none', async () => {
    prisma.skill.findFirst.mockResolvedValue({
      id: 's1',
      name: 'Writing',
      category: 'Communication',
      level: 'advanced',
      verified: false,
      evidence: [1, 2, 3, 4, 5].map((n) => link(`https://blog${n}.example.com/post`)),
    })
    await verifySkill({ userId: 'me', skillId: 's1' })
    expect(describeLink).toHaveBeenCalledTimes(3)

    jest.clearAllMocks()
    prisma.skill.findFirst.mockResolvedValue({
      id: 's1',
      name: 'Writing',
      category: 'Communication',
      level: 'advanced',
      verified: false,
      evidence: [{ ...link('', 'just text'), url: null }],
    })
    await verifySkill({ userId: 'me', skillId: 's1' })
    expect(prisma.verifiedProfile.findMany).not.toHaveBeenCalled()
    expect(describeLink).not.toHaveBeenCalled()
  })
})
