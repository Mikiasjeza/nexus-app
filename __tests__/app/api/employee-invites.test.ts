/**
 * @jest-environment node
 */

import { GET as listEmployees, POST as inviteEmployees } from '@/app/api/employer/employees/route'
import { DELETE as removeEmployee } from '@/app/api/employer/employees/[id]/route'
import { GET as readInvite, POST as acceptInvite } from '@/app/api/employee-invite/route'
import { DELETE as stopSharing } from '@/app/api/employments/route'
import { hashInviteToken } from '@/lib/employer/access'

jest.mock('@/lib/db', () => ({
  prisma: {
    companyMember: { findFirst: jest.fn() },
    employeeInvite: {
      findMany: jest.fn(),
      findUnique: jest.fn(),
      create: jest.fn(),
      update: jest.fn(),
      count: jest.fn(),
    },
    companyEmployee: {
      findMany: jest.fn(),
      upsert: jest.fn(),
      deleteMany: jest.fn(),
    },
    user: { findUnique: jest.fn(), findMany: jest.fn() },
    notification: { createMany: jest.fn() },
    $transaction: jest.fn(async (ops: unknown[]) => Promise.all(ops)),
  },
}))
jest.mock('@/lib/auth/session', () => ({
  getSessionUserId: jest.fn(async () => 'me'),
  isGuestRequest: jest.fn(async () => false),
}))
jest.mock('@/lib/utils/rateLimit', () => ({ rateLimit: jest.fn(() => ({ allowed: true })) }))
jest.mock('@/lib/billing/company', () => ({ companyPlan: jest.fn(async () => 'free') }))
jest.mock('@/lib/billing/entitlements', () => ({
  companyCan: jest.fn(async () => ({ allowed: true, plan: 'free' })),
  upgradeRequiredBody: jest.fn((d: { reason: string }) => ({ error: d.reason })),
}))
jest.mock('@/lib/auth/email-verification', () => ({
  emailDeliveryConfigured: jest.fn(() => false),
}))
jest.mock('@/lib/email/client', () => ({ emailService: { sendEmail: jest.fn() } }))
jest.mock('@/lib/notifications', () => ({
  notify: jest.fn(async () => undefined),
  notifyCompany: jest.fn(async () => undefined),
}))

type Mock = jest.Mock
const { prisma } = jest.requireMock('@/lib/db') as {
  prisma: {
    companyMember: { findFirst: Mock }
    employeeInvite: Record<'findMany' | 'findUnique' | 'create' | 'update' | 'count', Mock>
    companyEmployee: Record<'findMany' | 'upsert' | 'deleteMany', Mock>
    user: { findUnique: Mock; findMany: Mock }
  }
}
const { getSessionUserId } = jest.requireMock('@/lib/auth/session') as {
  getSessionUserId: Mock
}
const { companyCan } = jest.requireMock('@/lib/billing/entitlements') as { companyCan: Mock }
const { emailDeliveryConfigured } = jest.requireMock('@/lib/auth/email-verification') as {
  emailDeliveryConfigured: Mock
}
const { emailService } = jest.requireMock('@/lib/email/client') as {
  emailService: { sendEmail: Mock }
}
const { notify, notifyCompany } = jest.requireMock('@/lib/notifications') as {
  notify: Mock
  notifyCompany: Mock
}

const json = (body: unknown, method = 'POST') =>
  new Request('http://x', { method, body: JSON.stringify(body) })
const member = (role: string) => ({
  id: 'm1',
  role,
  companyId: 'c1',
  company: { name: 'Acme', slug: 'acme' },
})

beforeEach(() => {
  jest.clearAllMocks()
  getSessionUserId.mockResolvedValue('me')
  companyCan.mockResolvedValue({ allowed: true, plan: 'free' })
  emailDeliveryConfigured.mockReturnValue(false)
})

describe('inviting employees', () => {
  beforeEach(() => {
    prisma.companyMember.findFirst.mockResolvedValue(member('owner'))
    prisma.companyEmployee.findMany.mockResolvedValue([])
    prisma.employeeInvite.findMany.mockResolvedValue([])
    prisma.employeeInvite.count.mockResolvedValue(0)
    prisma.employeeInvite.create.mockImplementation(async ({ data }) => ({
      id: `inv-${data.email}`,
    }))
    prisma.employeeInvite.update.mockImplementation(async ({ where }) => ({ id: where.id }))
    prisma.user.findUnique.mockResolvedValue({ name: 'Sam' })
    prisma.user.findMany.mockResolvedValue([])
  })

  it('is for owners and admins only', async () => {
    prisma.companyMember.findFirst.mockResolvedValue(member('recruiter'))
    expect((await inviteEmployees(json({ emails: 'a@x.com' }))).status).toBe(403)
  })

  it('goes through the companyCan gate', async () => {
    companyCan.mockResolvedValue({ allowed: false, plan: 'free', reason: 'No', upgradeTo: null })
    expect((await inviteEmployees(json({ emails: 'a@x.com' }))).status).toBe(402)
    expect(companyCan).toHaveBeenCalledWith('c1', 'employee_invites')
  })

  it('refuses bad addresses and too many at once', async () => {
    expect((await inviteEmployees(json({ emails: 'not-an-email' }))).status).toBe(400)
    const many = Array.from({ length: 21 }, (_, i) => `p${i}@x.com`).join(',')
    expect((await inviteEmployees(json({ emails: many }))).status).toBe(400)
  })

  it('stores only a token hash and returns a link when email is not set up', async () => {
    const res = await inviteEmployees(
      json({ emails: 'A@x.com, b@x.com', skills: 'SQL, sql, React', message: 'Hi' })
    )
    expect(res.status).toBe(200)
    const body = await res.json()
    expect(body.sent).toHaveLength(2)
    const created = prisma.employeeInvite.create.mock.calls[0][0].data
    expect(created).toMatchObject({
      companyId: 'c1',
      email: 'a@x.com',
      suggestedSkills: ['SQL', 'React'],
      message: 'Hi',
      invitedBy: 'me',
    })
    const token = new URL(body.sent[0].link).searchParams.get('token')!
    expect(created.tokenHash).toBe(hashInviteToken(token))
    expect(JSON.stringify(created)).not.toContain(token)
    expect(emailService.sendEmail).not.toHaveBeenCalled()
  })

  it('emails when Resend is set up, and then returns no link', async () => {
    emailDeliveryConfigured.mockReturnValue(true)
    emailService.sendEmail.mockResolvedValue(undefined)
    const body = await (await inviteEmployees(json({ emails: 'a@x.com' }))).json()
    expect(emailService.sendEmail).toHaveBeenCalledWith(expect.objectContaining({ to: 'a@x.com' }))
    expect(body.sent[0]).toEqual({ email: 'a@x.com', emailed: true, notified: false })
  })

  it('renews a waiting invite, skips people who accepted, and rings existing accounts', async () => {
    prisma.companyEmployee.findMany.mockResolvedValue([{ user: { email: 'done@x.com' } }])
    prisma.employeeInvite.findMany.mockResolvedValue([{ id: 'old', email: 'wait@x.com' }])
    prisma.user.findMany.mockResolvedValue([{ id: 'u-wait', email: 'wait@x.com' }])
    const body = await (await inviteEmployees(json({ emails: 'done@x.com wait@x.com' }))).json()
    expect(body.alreadyJoined).toEqual(['done@x.com'])
    expect(prisma.employeeInvite.create).not.toHaveBeenCalled()
    expect(prisma.employeeInvite.update).toHaveBeenCalledWith(
      expect.objectContaining({ where: { id: 'old' } })
    )
    expect(notify).toHaveBeenCalledWith(
      ['u-wait'],
      expect.objectContaining({ type: 'employee_invite', href: '/employee-invite?invite=old' })
    )
  })

  it('enforces the per-plan limit of waiting invites', async () => {
    prisma.employeeInvite.count.mockResolvedValue(25)
    const res = await inviteEmployees(json({ emails: 'a@x.com' }))
    expect(res.status).toBe(402)
    expect(prisma.employeeInvite.create).not.toHaveBeenCalled()
  })
})

describe('the employees list', () => {
  it('shows names and skills only for public, discoverable passports (rule 5)', async () => {
    prisma.companyMember.findFirst.mockResolvedValue(member('viewer'))
    const future = new Date(Date.now() + 86_400_000)
    prisma.employeeInvite.findMany.mockResolvedValue([
      {
        id: 'i1',
        email: 'open@x.com',
        suggestedSkills: ['SQL'],
        createdAt: new Date(),
        expiresAt: future,
        acceptedAt: new Date(),
      },
      {
        id: 'i2',
        email: 'hidden@x.com',
        suggestedSkills: [],
        createdAt: new Date(),
        expiresAt: future,
        acceptedAt: new Date(),
      },
      {
        id: 'i3',
        email: 'wait@x.com',
        suggestedSkills: [],
        createdAt: new Date(),
        expiresAt: future,
        acceptedAt: null,
      },
    ])
    const user = (open: boolean) => ({
      name: open ? 'Open Person' : 'Hidden Person',
      publicProfile: true,
      discoverableByEmployers: open,
      shareableId: 's',
      skills: [{ name: 'SQL', verified: true }],
    })
    prisma.companyEmployee.findMany.mockResolvedValue([
      { id: 'e1', inviteId: 'i1', joinedAt: new Date(), user: user(true) },
      { id: 'e2', inviteId: 'i2', joinedAt: new Date(), user: user(false) },
    ])
    const res = await listEmployees()
    const body = await res.json()
    expect(body.canManage).toBe(false)
    const [open, hidden, wait] = body.invites
    expect(open.employee).toMatchObject({
      visible: true,
      name: 'Open Person',
      verifiedSkills: ['SQL'],
      suggested: [{ name: 'SQL', state: 'verified' }],
    })
    expect(hidden.employee).toEqual({
      employeeId: 'e2',
      joinedAt: expect.any(String),
      visible: false,
    })
    expect(JSON.stringify(body)).not.toContain('Hidden Person')
    expect(wait).toMatchObject({ status: 'pending', employee: null })
    // Only public, published skills are read.
    expect(
      prisma.companyEmployee.findMany.mock.calls[0][0].select.user.select.skills.where
    ).toEqual({
      visibility: 'public',
      status: 'published',
    })
  })

  it('is closed to people without a company', async () => {
    prisma.companyMember.findFirst.mockResolvedValue(null)
    expect((await listEmployees()).status).toBe(404)
  })
})

describe('accepting an employee invite', () => {
  const invite = (extra: object = {}) => ({
    id: 'i1',
    email: 'me@co.com',
    companyId: 'c1',
    suggestedSkills: ['SQL'],
    message: null,
    expiresAt: new Date(Date.now() + 60_000),
    acceptedAt: null,
    company: { name: 'Acme', slug: 'acme' },
    ...extra,
  })

  it('reads an invite by token without revealing the address', async () => {
    prisma.employeeInvite.findUnique.mockResolvedValue(invite())
    const res = await readInvite(new Request('http://x/api/employee-invite?token=abc'))
    expect(res.status).toBe(200)
    const body = await res.json()
    expect(body).toMatchObject({ companyName: 'Acme', status: 'pending', suggestedSkills: ['SQL'] })
    expect(JSON.stringify(body)).not.toContain('me@co.com')
    expect(prisma.employeeInvite.findUnique).toHaveBeenCalledWith(
      expect.objectContaining({ where: { tokenHash: hashInviteToken('abc') } })
    )
  })

  it('reads an invite by id only for the invited address', async () => {
    prisma.employeeInvite.findUnique.mockResolvedValue(invite())
    prisma.user.findUnique.mockResolvedValue({ email: 'someone@else.com' })
    expect((await readInvite(new Request('http://x/api/employee-invite?invite=i1'))).status).toBe(
      404
    )
    prisma.user.findUnique.mockResolvedValue({ email: 'ME@co.com' })
    expect((await readInvite(new Request('http://x/api/employee-invite?invite=i1'))).status).toBe(
      200
    )
  })

  it('needs a session', async () => {
    getSessionUserId.mockResolvedValue(null)
    expect((await acceptInvite(json({ token: 'abc' }))).status).toBe(401)
  })

  it('refuses expired and used invites', async () => {
    prisma.employeeInvite.findUnique.mockResolvedValue(invite({ expiresAt: new Date(0) }))
    expect((await acceptInvite(json({ token: 'abc' }))).status).toBe(400)
    prisma.employeeInvite.findUnique.mockResolvedValue(invite({ acceptedAt: new Date() }))
    expect((await acceptInvite(json({ token: 'abc' }))).status).toBe(400)
  })

  it('needs the invited address', async () => {
    prisma.employeeInvite.findUnique.mockResolvedValue(invite())
    prisma.user.findUnique.mockResolvedValue({ email: 'other@co.com', name: 'O' })
    const res = await acceptInvite(json({ token: 'abc' }))
    expect(res.status).toBe(403)
    expect((await res.json()).wrongAccount).toBe(true)
    expect(prisma.companyEmployee.upsert).not.toHaveBeenCalled()
  })

  it('links the person to the company, without a team seat, and tells the team', async () => {
    prisma.employeeInvite.findUnique.mockResolvedValue(invite())
    prisma.user.findUnique.mockResolvedValue({ email: 'me@co.com', name: 'Me' })
    const res = await acceptInvite(json({ token: 'abc' }))
    expect(res.status).toBe(200)
    expect(prisma.companyEmployee.upsert).toHaveBeenCalledWith(
      expect.objectContaining({
        create: { companyId: 'c1', userId: 'me', inviteId: 'i1' },
      })
    )
    expect(prisma.employeeInvite.update).toHaveBeenCalledWith({
      where: { id: 'i1' },
      data: { acceptedAt: expect.any(Date) },
    })
    expect(prisma.companyMember.findFirst).not.toHaveBeenCalled()
    expect(notifyCompany).toHaveBeenCalledWith(
      'c1',
      expect.objectContaining({ type: 'employee_joined', href: '/employer/employees' })
    )
  })
})

describe('ending the link', () => {
  const params = (id: string) => ({ params: Promise.resolve({ id }) })

  it('cancels a waiting invite by expiring it', async () => {
    prisma.companyMember.findFirst.mockResolvedValue(member('admin'))
    prisma.employeeInvite.findUnique.mockResolvedValue({
      companyId: 'c1',
      acceptedAt: null,
      expiresAt: new Date(Date.now() + 60_000),
    })
    const res = await removeEmployee(new Request('http://x'), params('i1'))
    expect((await res.json()).removed).toBe('invite')
    expect(prisma.employeeInvite.update).toHaveBeenCalledWith({
      where: { id: 'i1' },
      data: { expiresAt: expect.any(Date) },
    })
  })

  it("won't touch another company's invites", async () => {
    prisma.companyMember.findFirst.mockResolvedValue(member('owner'))
    prisma.employeeInvite.findUnique.mockResolvedValue({
      companyId: 'other',
      acceptedAt: null,
      expiresAt: new Date(),
    })
    expect((await removeEmployee(new Request('http://x'), params('i1'))).status).toBe(404)
  })

  it('lets a person stop sharing only their own links', async () => {
    prisma.companyEmployee.deleteMany.mockResolvedValue({ count: 1 })
    const res = await stopSharing(
      new Request('http://x/api/employments?id=e1', { method: 'DELETE' })
    )
    expect(res.status).toBe(200)
    expect(prisma.companyEmployee.deleteMany).toHaveBeenCalledWith({
      where: { id: 'e1', userId: 'me' },
    })
  })
})
