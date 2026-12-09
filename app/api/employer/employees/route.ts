/**
 * GET  /api/employer/employees   invites and the employees who accepted, with their progress
 * POST /api/employer/employees   { emails, skills?, message? }  invite employees (owners and admins)
 *
 * Accepting an invite lets the company see the person's verified skills. It adds
 * no team member and costs no seat. Names and skills are shown only while the
 * person's passport is public and visible to employers (rule 5 of docs/PRIVACY_AUDIT.md).
 */

import { NextResponse } from 'next/server'
import { z } from 'zod'
import { prisma } from '@/lib/db'
import { getSessionUserId, isGuestRequest } from '@/lib/auth/session'
import { canManageTeam, membershipFor, newInviteToken } from '@/lib/employer/access'
import { companyCan, upgradeRequiredBody } from '@/lib/billing/entitlements'
import {
  EMPLOYEE_INVITE_DAYS,
  MAX_EMAILS_PER_REQUEST,
  cleanSkills,
  employeeInviteBlock,
  employerMaySee,
  inviteStatus,
  splitList,
  suggestedProgress,
} from '@/lib/employer/employees'
import { emailDeliveryConfigured } from '@/lib/auth/email-verification'
import { emailService } from '@/lib/email/client'
import { employeeInviteEmailHtml, employeeInviteEmailText } from '@/lib/email/templates'
import { notify } from '@/lib/notifications'
import { getAppUrl } from '@/lib/config/env'
import { rateLimit } from '@/lib/utils/rateLimit'

export const dynamic = 'force-dynamic'

export async function GET() {
  if (await isGuestRequest()) {
    return NextResponse.json({ invites: [], canManage: false, emailConfigured: false })
  }
  const userId = await getSessionUserId()
  if (!userId) return NextResponse.json({ error: 'Not authenticated' }, { status: 401 })
  const membership = await membershipFor(userId)
  if (!membership)
    return NextResponse.json({ error: 'No company for this account' }, { status: 404 })
  const access = await companyCan(membership.companyId, 'employee_invites')
  if (!access.allowed) return NextResponse.json(upgradeRequiredBody(access), { status: 402 })

  const [invites, employees] = await Promise.all([
    prisma.employeeInvite.findMany({
      where: { companyId: membership.companyId },
      orderBy: { createdAt: 'desc' },
      take: 500,
      select: {
        id: true,
        email: true,
        suggestedSkills: true,
        createdAt: true,
        expiresAt: true,
        acceptedAt: true,
      },
    }),
    prisma.companyEmployee.findMany({
      where: { companyId: membership.companyId },
      orderBy: { joinedAt: 'desc' },
      take: 500,
      select: {
        id: true,
        inviteId: true,
        joinedAt: true,
        user: {
          select: {
            name: true,
            publicProfile: true,
            discoverableByEmployers: true,
            shareableId: true,
            skills: {
              where: { visibility: 'public', status: 'published' },
              select: { name: true, verified: true },
            },
          },
        },
      },
    }),
  ])

  const employeeByInvite = new Map(employees.map((e) => [e.inviteId, e]))
  const now = new Date()

  const describeEmployee = (
    employee: (typeof employees)[number],
    suggested: string[]
  ): Record<string, unknown> => {
    const visible = employerMaySee(employee.user)
    if (!visible) {
      return { employeeId: employee.id, joinedAt: employee.joinedAt.toISOString(), visible: false }
    }
    const verified = employee.user.skills.filter((s) => s.verified).map((s) => s.name)
    return {
      employeeId: employee.id,
      joinedAt: employee.joinedAt.toISOString(),
      visible: true,
      name: employee.user.name,
      shareableId: employee.user.shareableId,
      verifiedSkills: verified,
      skillsAdded: employee.user.skills.length,
      suggested: suggestedProgress(suggested, employee.user.skills),
    }
  }

  const rows = invites.map((invite) => {
    const employee = employeeByInvite.get(invite.id)
    return {
      id: invite.id,
      email: invite.email,
      suggestedSkills: invite.suggestedSkills,
      createdAt: invite.createdAt.toISOString(),
      expiresAt: invite.expiresAt.toISOString(),
      status: inviteStatus(invite, now),
      employee: employee ? describeEmployee(employee, invite.suggestedSkills) : null,
    }
  })
  // People who joined through an invite that no longer exists still count.
  const orphans = employees
    .filter((e) => !e.inviteId || !invites.some((i) => i.id === e.inviteId))
    .map((e) => ({
      id: `employee-${e.id}`,
      email: null,
      suggestedSkills: [],
      createdAt: e.joinedAt.toISOString(),
      expiresAt: null,
      status: 'accepted' as const,
      employee: describeEmployee(e, []),
    }))

  return NextResponse.json({
    canManage: canManageTeam(membership.role),
    emailConfigured: emailDeliveryConfigured(),
    inviteDays: EMPLOYEE_INVITE_DAYS,
    invites: [...rows, ...orphans],
  })
}

const inviteSchema = z.object({
  emails: z.union([z.string().max(5000), z.array(z.string().max(320)).max(200)]),
  skills: z
    .union([z.string().max(2000), z.array(z.string().max(100)).max(50)])
    .optional()
    .default([]),
  message: z.string().trim().max(500).optional(),
})

const emailCheck = z.string().email()

export async function POST(request: Request) {
  try {
    if (await isGuestRequest()) {
      return NextResponse.json({ error: 'Guest preview is read-only.' }, { status: 403 })
    }
    const userId = await getSessionUserId()
    if (!userId) return NextResponse.json({ error: 'Not authenticated' }, { status: 401 })
    const membership = await membershipFor(userId)
    if (!membership || !canManageTeam(membership.role)) {
      return NextResponse.json(
        { error: 'Only owners and admins can invite employees.' },
        { status: 403 }
      )
    }
    const access = await companyCan(membership.companyId, 'employee_invites')
    if (!access.allowed) return NextResponse.json(upgradeRequiredBody(access), { status: 402 })

    const parsed = inviteSchema.safeParse(await request.json().catch(() => ({})))
    if (!parsed.success) {
      return NextResponse.json({ error: 'Check the invite and try again.' }, { status: 400 })
    }
    const emails = splitList(parsed.data.emails)
    const skills = cleanSkills(parsed.data.skills)
    const message = parsed.data.message || null
    if (emails.length === 0) {
      return NextResponse.json({ error: 'Add at least one email address.' }, { status: 400 })
    }
    if (emails.length > MAX_EMAILS_PER_REQUEST) {
      return NextResponse.json(
        { error: `Invite up to ${MAX_EMAILS_PER_REQUEST} people at a time.` },
        { status: 400 }
      )
    }
    const invalid = emails.filter((e) => !emailCheck.safeParse(e).success)
    if (invalid.length) {
      return NextResponse.json(
        { error: `These don't look like email addresses: ${invalid.slice(0, 5).join(', ')}` },
        { status: 400 }
      )
    }
    if (
      !rateLimit(`employees:invite:${membership.companyId}`, {
        maxRequests: 20,
        windowMs: 60 * 60_000,
      }).allowed
    ) {
      return NextResponse.json({ error: 'Too many invites. Try again later.' }, { status: 429 })
    }

    // People who already accepted are skipped; a pending invite is renewed, not duplicated.
    const [joined, pending] = await Promise.all([
      prisma.companyEmployee.findMany({
        where: { companyId: membership.companyId, user: { email: { in: emails } } },
        select: { user: { select: { email: true } } },
      }),
      prisma.employeeInvite.findMany({
        where: {
          companyId: membership.companyId,
          email: { in: emails },
          acceptedAt: null,
          expiresAt: { gt: new Date() },
        },
        select: { id: true, email: true },
      }),
    ])
    const joinedEmails = new Set(joined.map((j) => j.user.email.toLowerCase()))
    const pendingByEmail = new Map(pending.map((p) => [p.email, p.id]))
    const toInvite = emails.filter((e) => !joinedEmails.has(e))
    const fresh = toInvite.filter((e) => !pendingByEmail.has(e)).length

    const block = await employeeInviteBlock(membership.companyId, fresh)
    if (block) return NextResponse.json({ error: block, upgrade: true }, { status: 402 })

    const [inviter, existingUsers] = await Promise.all([
      prisma.user.findUnique({ where: { id: userId }, select: { name: true } }),
      prisma.user.findMany({
        where: { email: { in: toInvite, mode: 'insensitive' } },
        select: { id: true, email: true },
      }),
    ])
    const userByEmail = new Map(existingUsers.map((u) => [u.email.toLowerCase(), u.id]))
    const emailConfigured = emailDeliveryConfigured()
    const expiresAt = new Date(Date.now() + EMPLOYEE_INVITE_DAYS * 24 * 60 * 60 * 1000)
    const baseUrl = getAppUrl()

    const sent: { email: string; emailed: boolean; notified: boolean; link?: string }[] = []
    for (const email of toInvite) {
      const { token, tokenHash } = newInviteToken()
      const data = { suggestedSkills: skills, message, tokenHash, invitedBy: userId, expiresAt }
      const existingId = pendingByEmail.get(email)
      const invite = existingId
        ? await prisma.employeeInvite.update({
            where: { id: existingId },
            data,
            select: { id: true },
          })
        : await prisma.employeeInvite.create({
            data: { ...data, companyId: membership.companyId, email },
            select: { id: true },
          })
      const url = `${baseUrl}/employee-invite?token=${encodeURIComponent(token)}`

      let emailed = false
      if (emailConfigured) {
        const details = {
          companyName: membership.company.name,
          inviterName: inviter?.name ?? 'A colleague',
          skills,
          message,
          url,
          days: EMPLOYEE_INVITE_DAYS,
        }
        emailed = await emailService
          .sendEmail({
            to: email,
            subject: `${membership.company.name} invited you to verify your skills on Nexus`,
            html: employeeInviteEmailHtml(details),
            text: employeeInviteEmailText(details),
          })
          .then(() => true)
          .catch((e) => {
            console.error('Employee invite email failed:', e)
            return false
          })
      }

      // Someone who already has an account also hears about it under the bell. The link
      // names the invite, not its token: accepting still needs the invited address.
      const existingUserId = userByEmail.get(email)
      if (existingUserId) {
        await notify([existingUserId], {
          type: 'employee_invite',
          title: `${membership.company.name} invited you to verify your skills`,
          body: skills.length ? `Suggested: ${skills.join(', ')}` : undefined,
          href: `/employee-invite?invite=${invite.id}`,
        })
      }

      // Without email, the inviter gets the link to pass on themselves.
      sent.push({
        email,
        emailed,
        notified: Boolean(existingUserId),
        ...(emailed ? {} : { link: url }),
      })
    }

    return NextResponse.json({
      ok: true,
      sent,
      alreadyJoined: emails.filter((e) => joinedEmails.has(e)),
    })
  } catch (e) {
    console.error('Employee invite error:', e)
    return NextResponse.json({ error: 'Could not send the invites.' }, { status: 500 })
  }
}
