/**
 * Email preferences and one-click unsubscribe links, shared by the saved-candidate
 * alert emails (block 3) and the monthly digest (block 5). One `EmailPreference`
 * row per person, created the first time they get one of these emails; no row
 * means the defaults in the schema. Only the SHA-256 hash of the unsubscribe
 * token is stored, and each email carries a fresh token (as job alerts do).
 */

import { createHash, randomBytes } from 'crypto'
import { prisma } from '@/lib/db'

export const EMAIL_LISTS = ['alerts', 'digest', 'notifications'] as const
export type EmailList = (typeof EMAIL_LISTS)[number]

const LIST_FIELD = {
  alerts: 'alertEmails',
  digest: 'digestEmails',
  notifications: 'notificationEmails',
} as const satisfies Record<EmailList, string>

export const LIST_LABELS: Record<EmailList, string> = {
  alerts: 'saved-candidate alert emails',
  digest: 'the monthly digest',
  notifications: 'notification summary emails',
}

export const hashUnsubscribeToken = (token: string) =>
  createHash('sha256').update(token).digest('hex')

export function isEmailList(value: unknown): value is EmailList {
  return typeof value === 'string' && (EMAIL_LISTS as readonly string[]).includes(value)
}

/** A fresh token for this person's next email; the previous link stops working. */
export async function newUnsubscribeToken(userId: string): Promise<string> {
  const token = randomBytes(24).toString('base64url')
  const unsubscribeTokenHash = hashUnsubscribeToken(token)
  await prisma.emailPreference.upsert({
    where: { userId },
    create: { userId, unsubscribeTokenHash },
    update: { unsubscribeTokenHash },
  })
  return token
}

export function unsubscribeUrl(base: string, token: string, list: EmailList): string {
  return `${base}/api/email/unsubscribe?list=${list}&token=${encodeURIComponent(token)}`
}

/** One-click unsubscribe from an email link. True when the link was valid. */
export async function unsubscribeFromList(token: string, list: EmailList): Promise<boolean> {
  if (!/^[A-Za-z0-9_-]{20,64}$/.test(token)) return false
  const { count } = await prisma.emailPreference.updateMany({
    where: { unsubscribeTokenHash: hashUnsubscribeToken(token) },
    data: { [LIST_FIELD[list]]: false },
  })
  return count > 0
}
