/**
 * @jest-environment node
 */

import { EVIDENCE_LINK_SECONDS, loadEmployerEvidence } from '@/lib/skills/employer-evidence'

jest.mock('@/lib/db', () => ({ prisma: { skill: { findFirst: jest.fn() } } }))
jest.mock('@/lib/employer/access', () => ({ membershipRole: jest.fn() }))
jest.mock('@/lib/billing/entitlements', () => ({ companyCan: jest.fn() }))
jest.mock('@/lib/storage/upload', () => ({
  storageService: { keyFromUrl: jest.fn(), getPresignedUrl: jest.fn() },
}))
jest.mock('@/lib/skills/verified-at', () => ({ fillMissingVerifiedAt: jest.fn() }))

const { prisma } = jest.requireMock('@/lib/db') as { prisma: { skill: { findFirst: jest.Mock } } }
const { membershipRole } = jest.requireMock('@/lib/employer/access') as {
  membershipRole: jest.Mock
}
const { companyCan } = jest.requireMock('@/lib/billing/entitlements') as { companyCan: jest.Mock }
const { storageService } = jest.requireMock('@/lib/storage/upload') as {
  storageService: { keyFromUrl: jest.Mock; getPresignedUrl: jest.Mock }
}

const ID = 'a1b2c3d4e5f6'
const skillRow = (over: Record<string, unknown> = {}) => ({
  id: 's1',
  user: { discoverableByEmployers: true },
  evidence: [
    {
      type: 'code',
      url: 'https://github.com/someone/project',
      fileUrl: null,
      fileName: null,
      description: 'My service',
      createdAt: new Date('2026-11-01T00:00:00Z'),
    },
    {
      type: 'file',
      url: 'javascript:alert(1)',
      fileUrl: 'https://bucket.s3.us-east-1.amazonaws.com/skills/s1/1-design.pdf',
      fileName: 'design.pdf',
      description: null,
      createdAt: new Date('2026-11-02T00:00:00Z'),
    },
  ],
  aiAnalyses: [
    {
      confidenceScore: 0.87,
      explanation: 'Strong, specific work.',
      createdAt: new Date('2026-11-03T00:00:00Z'),
      followUp: {
        status: 'answered',
        questions: [{ id: 'q1', question: 'Why a queue?' }],
        answers: [{ id: 'q1', answer: 'Back-pressure.' }],
        explanation: 'Specific and correct.',
      },
    },
  ],
  ...over,
})

beforeEach(() => {
  jest.clearAllMocks()
  membershipRole.mockResolvedValue({ companyId: 'c1', role: 'recruiter' })
  companyCan.mockResolvedValue({ allowed: true, plan: 'free' })
  prisma.skill.findFirst.mockResolvedValue(skillRow())
  storageService.keyFromUrl.mockReturnValue('skills/s1/1-design.pdf')
  storageService.getPresignedUrl.mockResolvedValue('https://signed.example/design.pdf?sig=1')
})

describe('loadEmployerEvidence', () => {
  it('shows nothing to signed-out visitors and people without an employer account', async () => {
    expect(await loadEmployerEvidence(ID, null)).toEqual({ status: 'not_employer' })
    membershipRole.mockResolvedValueOnce(null)
    expect(await loadEmployerEvidence(ID, 'u1')).toEqual({ status: 'not_employer' })
    expect(prisma.skill.findFirst).not.toHaveBeenCalled()
  })

  it('asks the one gate, companyCan, for evidence_view', async () => {
    companyCan.mockResolvedValueOnce({ allowed: false, plan: 'free', reason: 'Upgrade.' })
    expect(await loadEmployerEvidence(ID, 'u1')).toEqual({
      status: 'not_allowed',
      reason: 'Upgrade.',
    })
    expect(companyCan).toHaveBeenCalledWith('c1', 'evidence_view')
  })

  it('needs a live public page: public passport, public skill, verified', async () => {
    prisma.skill.findFirst.mockResolvedValueOnce(null)
    expect(await loadEmployerEvidence(ID, 'u1')).toEqual({ status: 'not_found' })
    const where = prisma.skill.findFirst.mock.calls[0][0].where
    expect(where).toMatchObject({
      publicId: ID,
      verified: true,
      visibility: 'public',
      status: 'published',
      user: { publicProfile: true },
    })
  })

  it('hides evidence of people who are not discoverable by employers (privacy rule 5)', async () => {
    prisma.skill.findFirst.mockResolvedValueOnce(
      skillRow({ user: { discoverableByEmployers: false } })
    )
    expect(await loadEmployerEvidence(ID, 'u1')).toEqual({ status: 'not_discoverable' })
  })

  it('shows score, reasoning, answered Q&A and evidence with expiring file links', async () => {
    const access = await loadEmployerEvidence(ID, 'u1')
    if (access.status !== 'shown') throw new Error('expected shown')
    expect(access.evidence.confidencePercent).toBe(87)
    expect(access.evidence.reasoning).toBe('Strong, specific work.')
    expect(access.evidence.followUp).toEqual([
      { question: 'Why a queue?', answer: 'Back-pressure.' },
    ])
    expect(access.evidence.evidence[0].url).toBe('https://github.com/someone/project')
    // A non-http link is never rendered; the bucket address is never exposed.
    expect(access.evidence.evidence[1].url).toBeNull()
    expect(access.evidence.evidence[1].fileLink).toBe('https://signed.example/design.pdf?sig=1')
    expect(JSON.stringify(access)).not.toContain('amazonaws.com')
    expect(storageService.getPresignedUrl).toHaveBeenCalledWith(
      'skills/s1/1-design.pdf',
      EVIDENCE_LINK_SECONDS
    )
    expect(EVIDENCE_LINK_SECONDS).toBe(600)
  })

  it('lists a file by name only when storage cannot sign a link', async () => {
    storageService.getPresignedUrl.mockRejectedValue(new Error('S3 client not initialized'))
    jest.spyOn(console, 'error').mockImplementation(() => {})
    const access = await loadEmployerEvidence(ID, 'u1')
    if (access.status !== 'shown') throw new Error('expected shown')
    expect(access.evidence.evidence[1]).toMatchObject({ fileName: 'design.pdf', fileLink: null })
  })

  it('does not show questions that are still pending', async () => {
    const row = skillRow()
    row.aiAnalyses[0].followUp.status = 'pending'
    prisma.skill.findFirst.mockResolvedValueOnce(row)
    const access = await loadEmployerEvidence(ID, 'u1')
    if (access.status !== 'shown') throw new Error('expected shown')
    expect(access.evidence.followUp).toBeNull()
  })
})
