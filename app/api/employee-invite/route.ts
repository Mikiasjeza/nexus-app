/**
 * GET  /api/employee-invite?token=…  (or ?invite=… when signed in as the invited address)
 *      what the invite asks: company, suggested skills, note, and whether it still works
 * POST /api/employee-invite  { token } or { inviteId }
 *      accept: the company may see your verified skills while your passport is public.
 *      You don't join their team and nothing else about your account changes.
 *
 * Public, because invite links reach signed-out people. The token is 32 random
 * bytes and only its hash is stored; an invite id works only for the invited address.
 */

import { NextResponse } from 'next/server'
import { prisma } from '@/lib/db'
import { getSessionUserId } from '@/lib/auth/session'
import { hashInviteToken } from '@/lib/employer/access'
import { inviteStatus } from '@/lib/employer/employees'
import { notifyCompany } from '@/lib/notifications'
import { rateLimit } from '@/lib/utils/rateLimit'

export const dynamic = 'force-dynamic'

const inviteSelect = {
  id: true,
  email: true,
  companyId: true,
  suggestedSkills: true,
  message: true,
  expiresAt: true,
  acceptedAt: true,
  company: { select: { name: true, slug: true } },
} as const

async function findInvite(token: string, inviteId: string, userId: string | null) {
  if (token) {
    if (token.length > 200) return null
    return prisma.employeeInvite.findUnique({
      where: { tokenHash: hashInviteToken(token) },
      select: inviteSelect,
    })
  }
  if (inviteId && userId && inviteId.length <= 64) {
    const [invite, user] = await Promise.all([
      prisma.employeeInvite.findUnique({ where: { id: inviteId }, select: inviteSelect }),
      prisma.user.findUnique({ where: { id: userId }, select: { email: true } }),
    ])
    if (invite && user && invite.email.toLowerCase() === user.email.toLowerCase()) return invite
  }
  return null
}

export async function GET(request: Request) {
  const url = new URL(request.url)
  const token = url.searchParams.get('token') ?? ''
  const inviteId = url.searchParams.get('invite') ?? ''
  const ip = request.headers.get('x-forwarded-for')?.split(',')[0]?.trim() || 'unknown'
  if (!rateLimit(`employee-invite:get:${ip}`, { maxRequests: 30, windowMs: 60_000 }).allowed) {
    return NextResponse.json({ error: 'Too many requests. Try again shortly.' }, { status: 429 })
  }
  const userId = await getSessionUserId()
  const invite = await findInvite(token, inviteId, userId)
  if (!invite) {
    return NextResponse.json({ error: 'This invite link is not valid.' }, { status: 404 })
  }
  return NextResponse.json({
    companyName: invite.company.name,
    companySlug: invite.company.slug,
    suggestedSkills: invite.suggestedSkills,
    message: invite.message,
    expiresAt: invite.expiresAt.toISOString(),
    status: inviteStatus(invite),
  })
}

export async function POST(request: Request) {
  try {
    const userId = await getSessionUserId()
    if (!userId) return NextResponse.json({ error: 'Sign in first.' }, { status: 401 })
    if (
      !rateLimit(`employee-invite:accept:${userId}`, { maxRequests: 10, windowMs: 10 * 60_000 })
        .allowed
    ) {
      return NextResponse.json({ error: 'Too many attempts. Try again later.' }, { status: 429 })
    }
    const body = await request.json().catch(() => ({}))
    const token = typeof body.token === 'string' ? body.token : ''
    const inviteId = typeof body.inviteId === 'string' ? body.inviteId : ''
    if (!token && !inviteId) {
      return NextResponse.json({ error: 'This invite link is not valid.' }, { status: 400 })
    }

    const invite = await findInvite(token, inviteId, userId)
    if (!invite) {
      return NextResponse.json({ error: 'This invite link is not valid.' }, { status: 404 })
    }
    if (invite.acceptedAt) {
      return NextResponse.json({ error: 'This invite has already been accepted.' }, { status: 400 })
    }
    if (invite.expiresAt < new Date()) {
      return NextResponse.json(
        { error: 'This invite has expired or was cancelled. Ask for a new one.' },
        { status: 400 }
      )
    }

    const user = await prisma.user.findUnique({
      where: { id: userId },
      select: { email: true, name: true },
    })
    if (!user || user.email.toLowerCase() !== invite.email.toLowerCase()) {
      return NextResponse.json(
        {
          error: `This invite is for ${invite.email}. Sign in with that address to accept it.`,
          wrongAccount: true,
        },
        { status: 403 }
      )
    }

    const now = new Date()
    await prisma.$transaction([
      prisma.companyEmployee.upsert({
        where: { companyId_userId: { companyId: invite.companyId, userId } },
        create: { companyId: invite.companyId, userId, inviteId: invite.id },
        update: { inviteId: invite.id },
      }),
      prisma.employeeInvite.update({ where: { id: invite.id }, data: { acceptedAt: now } }),
    ])

    // The team hears that someone joined, without the name: the employees page shows
    // more only while the person's passport is public (rule 5 of docs/PRIVACY_AUDIT.md).
    await notifyCompany(invite.companyId, {
      type: 'employee_joined',
      title: `${invite.email} accepted your invite to verify their skills`,
      href: '/employer/employees',
    })

    return NextResponse.json({
      ok: true,
      companyName: invite.company.name,
      suggestedSkills: invite.suggestedSkills,
    })
  } catch (e) {
    console.error('Accept employee invite error:', e)
    return NextResponse.json({ error: 'Could not accept the invite.' }, { status: 500 })
  }
}
