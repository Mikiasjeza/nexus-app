/**
 * Server-side session helpers for API routes.
 * Uses HTTP-only cookie + Prisma Session store.
 */

import { cookies } from 'next/headers'
import { prisma } from '@/lib/db'
import { env } from '@/lib/config/env'
import { decidePrelaunchAccess, prelaunchEnabled } from '@/lib/prelaunch'
import { isLiveStatus } from '@/lib/billing/status'
import { startEarly } from '@/lib/utils/start-early'

const COOKIE_NAME = 'nexus_session'
const GUEST_PREVIEW_COOKIE_NAME = 'nexus_guest_preview'
const SESSION_MAX_AGE_DAYS = 7

function getToken(): string {
  const chars = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789'
  let result = ''
  const bytes = new Uint8Array(32)
  if (typeof crypto !== 'undefined' && crypto.getRandomValues) {
    crypto.getRandomValues(bytes)
  }
  for (let i = 0; i < 32; i++) result += chars[bytes[i]! % chars.length]
  return result
}

export async function getSessionToken(): Promise<string | null> {
  const cookieStore = await cookies()
  const token = cookieStore.get(COOKIE_NAME)?.value ?? null
  return token
}

export async function hasGuestPreviewSession(): Promise<boolean> {
  const cookieStore = await cookies()
  return cookieStore.get(GUEST_PREVIEW_COOKIE_NAME)?.value === 'true'
}

export async function getSessionUserId(): Promise<string | null> {
  const token = await getSessionToken()
  if (!token) return null

  const session = await prisma.session.findUnique({
    where: { token },
    select: { userId: true, expiresAt: true },
  })
  const isExpired = Boolean(session && session.expiresAt < new Date())
  if (!session || isExpired) return null
  // Pre-launch mode: only admins, the allowlist and paying customers are signed in.
  if (prelaunchEnabled() && !(await cachedPrelaunchAccess(session.userId))) return null
  return session.userId
}

/**
 * hasPrelaunchAccess reads the database and every signed-in request asks it,
 * so each server instance remembers the answer for a minute. A change
 * (a new payment, an allowlist edit) shows within that minute.
 */
const ACCESS_TTL_MS = 60_000
const accessCache = new Map<string, { ok: boolean; at: number }>()

async function cachedPrelaunchAccess(userId: string): Promise<boolean> {
  const hit = accessCache.get(userId)
  if (hit && Date.now() - hit.at < ACCESS_TTL_MS) return hit.ok
  const ok = await hasPrelaunchAccess(userId)
  if (accessCache.size >= 1000) accessCache.clear()
  accessCache.set(userId, { ok, at: Date.now() })
  return ok
}

/** For tests. */
export function clearPrelaunchAccessCache() {
  accessCache.clear()
}

/** Admin, allowlisted, or a live paid subscription (personal or through their company). */
export async function hasPrelaunchAccess(userId: string): Promise<boolean> {
  // One query for the person's own plans and those of every company they
  // belong to, sent alongside the account lookup: one round trip in all.
  const subscriptions = startEarly(
    prisma.subscription.findMany({
      where: { OR: [{ userId }, { company: { members: { some: { userId } } } }] },
      select: { plan: true, status: true },
    })
  )
  const user = await prisma.user.findUnique({
    where: { id: userId },
    select: { email: true, emailVerified: true, createdAt: true },
  })
  if (!user) return false
  const subs = await subscriptions
  return decidePrelaunchAccess({
    email: user.email,
    emailVerified: user.emailVerified,
    createdAt: user.createdAt,
    livePaidPlans: subs.filter((s) => isLiveStatus(s.status)).map((s) => s.plan),
  })
}

export async function createSession(userId: string): Promise<string> {
  const token = getToken()
  const expiresAt = new Date()
  expiresAt.setDate(expiresAt.getDate() + SESSION_MAX_AGE_DAYS)

  await prisma.session.create({
    data: { userId, token, expiresAt },
  })
  return token
}

export async function deleteSession(token: string): Promise<void> {
  await prisma.session.deleteMany({ where: { token } })
}

export async function setSessionCookie(token: string): Promise<void> {
  const cookieStore = await cookies()
  cookieStore.set(COOKIE_NAME, token, {
    httpOnly: true,
    secure: process.env.NODE_ENV === 'production',
    sameSite: 'lax',
    maxAge: SESSION_MAX_AGE_DAYS * 24 * 60 * 60,
    path: '/',
  })
}

export async function clearSessionCookie(): Promise<void> {
  const cookieStore = await cookies()
  cookieStore.delete(COOKIE_NAME)
}

export async function setGuestPreviewCookie(): Promise<void> {
  const cookieStore = await cookies()
  cookieStore.set(GUEST_PREVIEW_COOKIE_NAME, 'true', {
    httpOnly: true,
    secure: process.env.NODE_ENV === 'production',
    sameSite: 'lax',
    maxAge: 24 * 60 * 60,
    path: '/',
  })
}

export async function clearGuestPreviewCookie(): Promise<void> {
  const cookieStore = await cookies()
  cookieStore.delete(GUEST_PREVIEW_COOKIE_NAME)
}

export { COOKIE_NAME, GUEST_PREVIEW_COOKIE_NAME, SESSION_MAX_AGE_DAYS }

/** True in guest mode or a guest preview session: serve read-only sample data. */
export async function isGuestRequest(): Promise<boolean> {
  return env.isGuestMode || (await hasGuestPreviewSession())
}
