/**
 * The public face of a credential: what anyone holding its id may see.
 * Holder name, skill, level, mode, identity level, the conditions it was
 * taken under (browser lockdown, camera), score and dates. Nothing from the
 * submission, the evaluation or the integrity log itself.
 */

import { prisma } from '@/lib/db'
import { isGuestRequest } from '@/lib/auth/session'
import { startEarly } from '@/lib/utils/start-early'
import { MODE_LABELS, getAssessment } from './catalog'
import { prismaAssessmentStore } from './prisma-store'
import { effectiveStatus } from './service'
import type { CredentialRecord } from './store'
import type { IdentityAssurance } from './types'
import {
  PROCTORING_LABELS,
  proctoringLevel,
  SNAPSHOT_EVENT,
  type ProctoringLevel,
} from './proctoring'

export const CREDENTIAL_ID_PATTERN = /^NX-[0-9A-Z]{4}-[0-9A-Z]{4}-[0-9A-Z]{4}$/

export const IDENTITY_LABELS: Record<IdentityAssurance, { label: string; detail: string }> = {
  A_SELF_ASSERTED: {
    label: 'Account holder',
    detail: 'Taken by the holder of this Nexus account. Identity documents were not checked.',
  },
  B_IDENTITY_CHECKED: {
    label: 'Identity checked',
    detail: 'The holder’s government ID was checked against a live selfie before the attempt.',
  },
  C_SUPERVISED: {
    label: 'Supervised',
    detail: 'Taken under live supervision after an identity check.',
  },
}

/** Shown for the guest preview only, so the page can be seen without real data. */
export const SAMPLE_CREDENTIAL_ID = 'NX-SAMP-LE00-0001'

export function normaliseCredentialId(raw: string): string {
  return raw.trim().toUpperCase()
}

export function toPublicCredential(
  credential: CredentialRecord,
  holder: { name: string; profilePath: string | null },
  now: Date,
  /** Null for AI-assisted credentials, where the lockdown doesn't apply. */
  proctoring: ProctoringLevel | null = null
) {
  const def = getAssessment(credential.slug)
  const status = effectiveStatus(credential, now)
  return {
    id: credential.id,
    holder,
    skillName: credential.skillName,
    title: def?.title ?? credential.skillName,
    level: credential.level,
    mode: credential.mode,
    modeLabel: MODE_LABELS[credential.mode],
    identity: { level: credential.identityLevel, ...IDENTITY_LABELS[credential.identityLevel] },
    proctoring:
      credential.mode === 'independent' && proctoring
        ? { level: proctoring, ...PROCTORING_LABELS[proctoring] }
        : null,
    score: credential.score,
    passThreshold: def ? Math.round(def.rubric.passThreshold * 100) : null,
    status,
    issuedAt: credential.issuedAt.toISOString(),
    expiresAt: credential.expiresAt.toISOString(),
    revokedAt: credential.revokedAt?.toISOString() ?? null,
    rubric: { id: credential.rubricId, version: credential.rubricVersion },
    challenge: { id: credential.challengeId, version: credential.challengeVersion },
    measures: def?.measures ?? [],
    note: def?.note ?? null,
    sample: false,
  }
}

export type PublicCredential = ReturnType<typeof toPublicCredential>

export function sampleCredential(now: Date): PublicCredential {
  const issued = new Date(now.getTime() - 40 * 86_400_000)
  const expires = new Date(issued)
  expires.setUTCMonth(expires.getUTCMonth() + 24)
  return {
    ...toPublicCredential(
      {
        id: SAMPLE_CREDENTIAL_ID,
        userId: 'sample',
        attemptId: 'sample',
        slug: 'sql',
        skillName: 'SQL',
        level: 'Working level',
        mode: 'independent',
        identityLevel: 'A_SELF_ASSERTED',
        score: 84,
        rubricId: 'sql-core',
        rubricVersion: 1,
        challengeId: 'sales-cleanup',
        challengeVersion: 1,
        status: 'ACTIVE',
        issuedAt: issued,
        expiresAt: expires,
        revokedAt: null,
        revokedReason: null,
      },
      { name: 'Sample candidate', profilePath: null },
      now,
      'lockdown'
    ),
    sample: true,
  }
}

/** The proctoring level of each attempt, from its lockdown and snapshot events. */
async function proctoringFor(attemptIds: string[]): Promise<Map<string, ProctoringLevel>> {
  const levels = new Map<string, ProctoringLevel>()
  if (attemptIds.length === 0) return levels
  const rows = await prisma.attemptEvent.findMany({
    where: { attemptId: { in: attemptIds }, type: { in: ['lockdown', SNAPSHOT_EVENT] } },
    select: { attemptId: true, type: true, data: true },
  })
  for (const id of attemptIds) {
    const events = rows
      .filter((r) => r.attemptId === id)
      .map((r) => ({ type: r.type, data: (r.data ?? {}) as Record<string, unknown> }))
    levels.set(id, proctoringLevel(events))
  }
  return levels
}

export async function publicCredential(rawId: string): Promise<PublicCredential | null> {
  const id = normaliseCredentialId(rawId)
  const now = new Date()
  if (id === SAMPLE_CREDENTIAL_ID && (await isGuestRequest())) return sampleCredential(now)
  if (!CREDENTIAL_ID_PATTERN.test(id)) return null
  const credential = await prismaAssessmentStore.getCredential(id)
  if (!credential) return null
  // The proctoring level is read alongside the holder, and only used if the
  // holder is found.
  const proctoring = startEarly(proctoringFor([credential.attemptId]))
  const user = await prisma.user.findUnique({
    where: { id: credential.userId },
    select: { name: true, publicProfile: true, shareableId: true },
  })
  if (!user) return null
  const levels = await proctoring
  return toPublicCredential(
    credential,
    { name: user.name, profilePath: user.publicProfile ? `/share/${user.shareableId}` : null },
    now,
    levels.get(credential.attemptId) ?? 'none'
  )
}

/** Live credentials for a passport: not revoked, superseded or expired. */
export async function liveCredentials(userId: string): Promise<PublicCredential[]> {
  const now = new Date()
  const all = await prismaAssessmentStore.listCredentials(userId)
  const live = all.filter((c) => effectiveStatus(c, now) === 'ACTIVE')
  const levels = await proctoringFor(live.map((c) => c.attemptId))
  return live.map((c) =>
    toPublicCredential(c, { name: '', profilePath: null }, now, levels.get(c.attemptId) ?? 'none')
  )
}
