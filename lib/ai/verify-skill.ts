/**
 * The single path by which a skill becomes (or stops being) verified.
 *
 * Every place a user submits evidence calls verifySkill: the evidence upload
 * form, the verification page, and anything added later. It assesses all of
 * the skill's stored evidence plus anything just submitted, applies the
 * policy in ./verification.ts, records an AIAnalysis row and updates
 * Skill.verified in either direction.
 */

import { prisma } from '@/lib/db'
import { checkAiAnalysisQuota } from '@/lib/plan-usage'
import { normalizeSkillCategory } from '@/lib/skills-taxonomy'
import { describeGitHubRepository } from '@/lib/integrations/github-evidence'
import { alertSavedCandidate } from '@/lib/employer/alerts'
import { describeLink, detectPlatform } from '@/lib/integrations/link-evidence'
import { aiClient } from './client'
import { decideVerification, type EvidenceInput } from './verification'
import {
  followUpExpiresAt,
  normalizeFollowUpQuestions,
  notifyFollowUpWaiting,
  toFollowUpView,
  type FollowUpView,
} from './follow-up'

type StoredEvidence = {
  type: string
  url: string | null
  fileUrl: string | null
  fileName: string | null
  mimeType: string | null
  description: string | null
}

/** Describe stored evidence to the model. Uploaded binaries are described, not sent. */
export function storedEvidenceToInput(item: StoredEvidence): EvidenceInput {
  const description = item.description?.trim() ?? ''
  if (item.url) {
    return { type: 'link', content: description, metadata: { url: item.url } }
  }
  if (item.fileUrl) {
    const label = `Uploaded file "${item.fileName ?? 'file'}" (${item.mimeType ?? 'unknown type'}).`
    return {
      type: 'file',
      content: description ? `${label}\n${description}` : label,
      metadata: { fileName: item.fileName ?? undefined, mimeType: item.mimeType ?? undefined },
    }
  }
  return { type: 'text', content: description }
}

const MAX_GITHUB_LOOKUPS = 3

/** Replace GitHub repository links with what the repository actually contains. */
async function enrichGitHubLinks(
  evidence: EvidenceInput[],
  userId: string
): Promise<EvidenceInput[]> {
  const isGitHub = (item: EvidenceInput) =>
    item.type === 'link' && /^https?:\/\/(www\.)?github\.com\//i.test(item.metadata?.url ?? '')
  if (!evidence.some(isGitHub)) return evidence

  const connection = await prisma.oAuthConnection.findUnique({
    where: { userId_provider: { userId, provider: 'github' } },
    select: { providerId: true },
  })
  const submitterGithubId = connection?.providerId ?? null

  let lookups = 0
  return Promise.all(
    evidence.map(async (item) => {
      if (!isGitHub(item) || lookups >= MAX_GITHUB_LOOKUPS) return item
      lookups += 1
      const repository = await describeGitHubRepository(item.metadata!.url!, submitterGithubId)
      if (!repository) return item
      const note = item.content.trim() ? `Submitter's note: ${item.content.trim()}\n\n` : ''
      return {
        ...item,
        content: `${note}${repository.details}`,
        platformCheck: repository.authorship,
      }
    })
  )
}

const MAX_LINK_LOOKUPS = 3

/**
 * Replace design, data and writing links (Figma, Behance, Dribbble, Kaggle,
 * Medium, Substack, blogs) with what the page shows, plus whether the
 * submitter proved they own that account (plan block 7).
 */
async function enrichOtherLinks(
  evidence: EvidenceInput[],
  userId: string
): Promise<EvidenceInput[]> {
  const isReadable = (item: EvidenceInput) =>
    item.type === 'link' && !item.platformCheck && detectPlatform(item.metadata?.url ?? '') !== null
  if (!evidence.some(isReadable)) return evidence

  const profiles = await prisma.verifiedProfile.findMany({
    where: { userId, verifiedAt: { not: null } },
    select: { platform: true, url: true, verifiedAt: true },
  })

  let lookups = 0
  return Promise.all(
    evidence.map(async (item) => {
      if (!isReadable(item) || lookups >= MAX_LINK_LOOKUPS) return item
      lookups += 1
      const link = await describeLink(item.metadata!.url!, profiles)
      if (!link) return item
      const note = item.content.trim() ? `Submitter's note: ${item.content.trim()}\n\n` : ''
      return { ...item, content: `${note}${link.details}`, platformCheck: link.ownership }
    })
  )
}

export type VerifySkillOutcome =
  | {
      status: 'assessed'
      analysisId: string
      skillId: string
      skillName: string
      verified: boolean
      verifiedChanged: boolean
      confidenceScore: number
      explanation: string
      suggestedLevel: string | null
      improvements: string[]
      reasons: string[]
      model: string
      tokensUsed: number
      cost: number
      createdAt: string
      /**
       * Questions the person must answer before the skill shows as verified
       * (decision 5). Present only when this check passed.
       */
      followUp: FollowUpView | null
    }
  | { status: 'not_found' }
  | { status: 'no_evidence' }
  | { status: 'quota_exceeded'; plan: string; limit: number; used: number }

export async function verifySkill(options: {
  userId: string
  skillId: string
  /** Evidence submitted with this request that is not (or not fully) stored, e.g. pasted code. */
  submittedEvidence?: EvidenceInput[]
  evidenceId?: string
}): Promise<VerifySkillOutcome> {
  const { userId, skillId, submittedEvidence = [], evidenceId } = options

  const skill = await prisma.skill.findFirst({
    where: { id: skillId, userId },
    include: { evidence: { orderBy: { createdAt: 'desc' } } },
  })
  if (!skill) return { status: 'not_found' }

  const evidence = [...submittedEvidence, ...skill.evidence.map(storedEvidenceToInput)].filter(
    (item) => item.content.trim() || item.metadata?.url
  )
  if (evidence.length === 0) return { status: 'no_evidence' }

  const quota = await checkAiAnalysisQuota(userId)
  if (!quota.allowed) {
    return { status: 'quota_exceeded', plan: quota.plan, limit: quota.limit, used: quota.used }
  }

  const result = await aiClient.analyzeEvidence(
    skill.name,
    normalizeSkillCategory(skill.category),
    skill.level,
    await enrichOtherLinks(await enrichGitHubLinks(evidence, userId), userId)
  )
  const decision = decideVerification(result, skill.level, evidence)
  const explanation = [result.explanation, ...decision.reasons].join(' ')

  // A passing check with questions waits for the answers (decision 5): the
  // skill does not become verified yet, and one already verified keeps its
  // current state and date until the answers are graded. Without questions
  // (a reply that has none), a passing check verifies at once, as before.
  const questions = decision.verified ? normalizeFollowUpQuestions(result.followUpQuestions) : []
  const awaitingAnswers = questions.length > 0
  const nextVerified = awaitingAnswers ? skill.verified : decision.verified

  const { analysis, verifiedChanged, followUp } = await prisma.$transaction(async (tx) => {
    const analysis = await tx.aIAnalysis.create({
      data: {
        skillId,
        userId,
        evidenceId: evidenceId ?? null,
        model: result.model,
        confidenceScore: decision.confidenceScore,
        explanation,
        suggestedLevel: result.suggestedLevel,
        improvements: result.improvements,
        tokensUsed: result.tokensUsed,
        cost: result.cost,
      },
    })

    // A new check replaces any questions still waiting from an earlier one.
    await tx.verificationFollowUp.updateMany({
      where: { skillId, status: 'pending' },
      data: { status: 'expired' },
    })
    const followUp = awaitingAnswers
      ? await tx.verificationFollowUp.create({
          data: {
            analysisId: analysis.id,
            skillId,
            userId,
            questions,
            expiresAt: followUpExpiresAt(analysis.createdAt),
          },
        })
      : null

    const verifiedChanged = nextVerified !== skill.verified
    // Every passing check renews the verified date (verifications last 12 months).
    if (decision.verified && !awaitingAnswers) {
      await tx.skill.update({
        where: { id: skillId },
        data: { verified: true, verifiedAt: analysis.createdAt },
      })
    } else if (verifiedChanged) {
      await tx.skill.update({ where: { id: skillId }, data: { verified: false } })
    }
    if (verifiedChanged) {
      await tx.skillHistory.create({
        data: {
          skillId,
          userId,
          changes: [{ field: 'verified', oldValue: skill.verified, newValue: nextVerified }],
        },
      })
      await tx.activity.create({
        data: {
          userId,
          type: 'skill_updated',
          skillId,
          skillName: skill.name,
          message: nextVerified
            ? `AI verified ${skill.name}`
            : `${skill.name} is no longer verified`,
        },
      })
    }
    return { analysis, verifiedChanged, followUp }
  })

  if (followUp) await notifyFollowUpWaiting(userId, skill.name)

  // Teams that saved this person hear about a newly verified public skill (block 3).
  // alertSavedCandidate never throws, and checks the person is visible to employers.
  if (
    verifiedChanged &&
    nextVerified &&
    skill.visibility === 'public' &&
    skill.status === 'published'
  ) {
    await alertSavedCandidate(userId, { kind: 'skill_verified', skillName: skill.name })
  }

  return {
    status: 'assessed',
    analysisId: analysis.id,
    skillId,
    skillName: skill.name,
    verified: nextVerified,
    verifiedChanged,
    confidenceScore: analysis.confidenceScore,
    explanation: analysis.explanation,
    suggestedLevel: analysis.suggestedLevel,
    improvements: analysis.improvements,
    reasons: decision.reasons,
    model: analysis.model,
    tokensUsed: analysis.tokensUsed ?? 0,
    cost: analysis.cost ?? 0,
    createdAt: analysis.createdAt.toISOString(),
    followUp: followUp ? toFollowUpView(followUp) : null,
  }
}
