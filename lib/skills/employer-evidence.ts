/**
 * The employer view of a verified skill (block 6 of the feature plan).
 *
 * On /v/{id}, a signed-in member of an employer account sees how Nexus judged
 * the skill: the confidence score, the AI's reasoning, the follow-up questions
 * and answers, and the evidence itself. Uploaded files are reached only
 * through links that expire after 10 minutes, never a public bucket address.
 *
 * Shown only when all of these hold:
 *  - the skill has a public page (lib/skills/public-page.ts: public passport,
 *    public published skill, verified within 12 months)
 *  - the person is discoverable by employers (rule 5 of docs/PRIVACY_AUDIT.md)
 *  - the viewer belongs to a company whose plan includes 'evidence_view'
 *    (the one gate, companyCan)
 */

import { prisma } from '@/lib/db'
import { membershipRole } from '@/lib/employer/access'
import { companyCan } from '@/lib/billing/entitlements'
import { storageService } from '@/lib/storage/upload'
import { isPublicSkillId } from './public-links'
import { publicSkillWhere } from './public-page'
import { readAnswers, readQuestions } from '@/lib/ai/follow-up'

/** Signed file links last this long. */
export const EVIDENCE_LINK_SECONDS = 10 * 60
const MAX_EVIDENCE_ITEMS = 20

export type EmployerEvidenceItem = {
  type: string
  description: string | null
  /** An http(s) link the person submitted. */
  url: string | null
  /** An uploaded file: its name, and a short-lived link when storage can sign one. */
  fileName: string | null
  fileLink: string | null
  addedAt: string
}

export type EmployerEvidence = {
  confidencePercent: number | null
  reasoning: string | null
  checkedAt: string | null
  followUp: Array<{ question: string; answer: string }> | null
  followUpExplanation: string | null
  evidence: EmployerEvidenceItem[]
}

/** What the page shows a viewer: the evidence, or why it is not shown. */
export type EmployerEvidenceAccess =
  | { status: 'shown'; evidence: EmployerEvidence }
  | { status: 'not_employer' }
  | { status: 'not_allowed'; reason: string }
  | { status: 'not_discoverable' }
  | { status: 'not_found' }

function httpUrl(value: string | null): string | null {
  if (!value) return null
  try {
    const url = new URL(value)
    return url.protocol === 'http:' || url.protocol === 'https:' ? url.toString() : null
  } catch {
    return null
  }
}

/** A link to an uploaded file that expires, or null when storage can't sign one. */
async function signedFileLink(fileUrl: string | null): Promise<string | null> {
  if (!fileUrl) return null
  try {
    const key = storageService.keyFromUrl(fileUrl)
    if (!key) return null
    return await storageService.getPresignedUrl(key, EVIDENCE_LINK_SECONDS)
  } catch (error) {
    // Storage not configured here; the file is listed by name only.
    console.error('Evidence link signing failed:', error instanceof Error ? error.message : error)
    return null
  }
}

export async function loadEmployerEvidence(
  publicId: string,
  viewerUserId: string | null
): Promise<EmployerEvidenceAccess> {
  if (!viewerUserId) return { status: 'not_employer' }
  const membership = await membershipRole(viewerUserId)
  if (!membership) return { status: 'not_employer' }
  const access = await companyCan(membership.companyId, 'evidence_view')
  if (!access.allowed) return { status: 'not_allowed', reason: access.reason }

  const id = publicId.trim().toLowerCase()
  if (!isPublicSkillId(id)) return { status: 'not_found' }
  const skill = await prisma.skill.findFirst({
    where: publicSkillWhere(id),
    select: {
      id: true,
      user: { select: { discoverableByEmployers: true } },
      evidence: {
        orderBy: { createdAt: 'desc' },
        take: MAX_EVIDENCE_ITEMS,
        select: {
          type: true,
          url: true,
          fileUrl: true,
          fileName: true,
          description: true,
          createdAt: true,
        },
      },
      aiAnalyses: {
        orderBy: { createdAt: 'desc' },
        take: 1,
        select: {
          confidenceScore: true,
          explanation: true,
          createdAt: true,
          followUp: { select: { status: true, questions: true, answers: true, explanation: true } },
        },
      },
    },
  })
  if (!skill) return { status: 'not_found' }
  if (!skill.user.discoverableByEmployers) return { status: 'not_discoverable' }

  const analysis = skill.aiAnalyses[0] ?? null
  const followUpRow = analysis?.followUp?.status === 'answered' ? analysis.followUp : null
  const followUp = followUpRow
    ? (() => {
        const answers = readAnswers(followUpRow.answers)
        return readQuestions(followUpRow.questions).map((q) => ({
          question: q.question,
          answer: answers.find((a) => a.id === q.id)?.answer ?? '',
        }))
      })()
    : null

  const evidence = await Promise.all(
    skill.evidence.map(async (item) => ({
      type: item.type,
      description: item.description,
      url: httpUrl(item.url),
      fileName: item.fileUrl ? (item.fileName ?? 'file') : null,
      fileLink: await signedFileLink(item.fileUrl),
      addedAt: item.createdAt.toISOString(),
    }))
  )

  return {
    status: 'shown',
    evidence: {
      confidencePercent: analysis ? Math.round(analysis.confidenceScore * 100) : null,
      reasoning: analysis?.explanation ?? null,
      checkedAt: analysis?.createdAt.toISOString() ?? null,
      followUp,
      followUpExplanation: followUpRow?.explanation ?? null,
      evidence,
    },
  }
}
