/**
 * @jest-environment node
 */

import {
  PER_SUMMARY,
  SUMMARY_EXCLUDED_TYPES,
  sendNotificationSummaries,
  summaryWindow,
} from '@/lib/email/notification-summary'
import { getEmailPreferences, setEmailPreference } from '@/lib/email/preferences'

jest.mock('@/lib/db', () => ({
  prisma: {
    notification: { findMany: jest.fn() },
    user: { findMany: jest.fn() },
    emailPreference: { upsert: jest.fn(), findUnique: jest.fn() },
  },
}))
jest.mock('@/lib/email/client', () => ({ emailService: { sendEmail: jest.fn() } }))
jest.mock('@/lib/config/env', () => ({ getAppUrl: () => 'https://app.test' }))

const { prisma } = jest.requireMock('@/lib/db')
const { emailService } = jest.requireMock('@/lib/email/client')

const NOW = new Date('2026-12-10T06:34:12Z')
const ENV = { ...process.env }

const note = (userId: string, title: string, href: string | null = '/company/acme') => ({
  userId,
  title,
  body: null,
  href,
})

beforeEach(() => {
  jest.clearAllMocks()
  process.env.RESEND_API_KEY = 'test-key'
  process.env.EMAIL_FROM = 'Nexus <test@example.test>'
  prisma.notification.findMany.mockResolvedValue([])
  prisma.user.findMany.mockResolvedValue([])
  prisma.emailPreference.upsert.mockResolvedValue({})
  emailService.sendEmail.mockResolvedValue(undefined)
})
afterAll(() => {
  process.env = ENV
})

describe('summaryWindow', () => {
  it('covers the 24 hours before the start of the current hour', () => {
    const { start, end } = summaryWindow(NOW)
    expect(end.toISOString()).toBe('2026-12-10T06:00:00.000Z')
    expect(start.toISOString()).toBe('2026-12-09T06:00:00.000Z')
  })

  it('gives back-to-back windows for runs at the same hour on consecutive days', () => {
    const today = summaryWindow(NOW)
    const tomorrow = summaryWindow(new Date('2026-12-11T06:05:00Z'))
    expect(tomorrow.start.getTime()).toBe(today.end.getTime())
  })
})

describe('sendNotificationSummaries', () => {
  it('sends nothing and reads nothing without RESEND_API_KEY', async () => {
    delete process.env.RESEND_API_KEY
    expect(await sendNotificationSummaries(NOW)).toEqual({ sent: 0, skipped: 0 })
    expect(prisma.notification.findMany).not.toHaveBeenCalled()
    expect(emailService.sendEmail).not.toHaveBeenCalled()
  })

  it('sends nothing without EMAIL_FROM', async () => {
    delete process.env.EMAIL_FROM
    expect(await sendNotificationSummaries(NOW)).toEqual({ sent: 0, skipped: 0 })
    expect(emailService.sendEmail).not.toHaveBeenCalled()
  })

  it('asks only for unread, opted-in, non-employer notifications in the window', async () => {
    await sendNotificationSummaries(NOW)
    const where = prisma.notification.findMany.mock.calls[0][0].where
    expect(where.createdAt).toEqual({
      gte: new Date('2026-12-09T06:00:00Z'),
      lt: new Date('2026-12-10T06:00:00Z'),
    })
    expect(where.readAt).toBeNull()
    expect(where.type).toEqual({ notIn: SUMMARY_EXCLUDED_TYPES })
    expect(SUMMARY_EXCLUDED_TYPES).toEqual(
      expect.arrayContaining(['pool_alert', 'verified_digest'])
    )
    expect(where.user).toEqual({
      emailPreference: {
        is: { notificationEmails: true, updatedAt: { lt: new Date('2026-12-10T06:00:00Z') } },
      },
    })
  })

  it('sends nothing when there is nothing new', async () => {
    expect(await sendNotificationSummaries(NOW)).toEqual({ sent: 0, skipped: 0 })
    expect(prisma.user.findMany).not.toHaveBeenCalled()
    expect(emailService.sendEmail).not.toHaveBeenCalled()
  })

  it('sends one email per person with an unsubscribe link for the summary only', async () => {
    prisma.notification.findMany.mockResolvedValue([
      note('u1', 'Acme viewed your verified Go page'),
      note('u1', 'Acme viewed your passport'),
      note('u2', 'Globex <b>saved</b> you', null),
    ])
    prisma.user.findMany.mockResolvedValue([
      { id: 'u1', email: 'one@example.test', name: 'Ada Example' },
      { id: 'u2', email: 'two@example.test', name: 'Bo' },
    ])
    expect(await sendNotificationSummaries(NOW)).toEqual({ sent: 2, skipped: 0 })
    expect(emailService.sendEmail).toHaveBeenCalledTimes(2)
    const first = emailService.sendEmail.mock.calls[0][0]
    expect(first.to).toBe('one@example.test')
    expect(first.subject).toBe('2 new notifications on Nexus')
    expect(first.html).toContain('Acme viewed your verified Go page')
    expect(first.html).toContain('https://app.test/company/acme')
    expect(first.html).toMatch(/\/api\/email\/unsubscribe\?list=notifications&token=[\w-]+/)
    expect(first.text).toMatch(
      /Stop these emails: https:\/\/app\.test\/api\/email\/unsubscribe\?list=notifications/
    )
    const second = emailService.sendEmail.mock.calls[1][0]
    expect(second.subject).toBe('1 new notification on Nexus')
    expect(second.html).toContain('Globex &lt;b&gt;saved&lt;/b&gt; you')
    expect(second.html).toContain('https://app.test/dashboard')
  })

  it('lists at most PER_SUMMARY notifications and says how many more', async () => {
    prisma.notification.findMany.mockResolvedValue(
      Array.from({ length: PER_SUMMARY + 3 }, (_, i) => note('u1', `Item ${i}`))
    )
    prisma.user.findMany.mockResolvedValue([{ id: 'u1', email: 'a@example.test', name: 'A' }])
    await sendNotificationSummaries(NOW)
    const { html, subject } = emailService.sendEmail.mock.calls[0][0]
    expect(subject).toBe(`${PER_SUMMARY + 3} new notifications on Nexus`)
    expect(html.match(/<li>/g)).toHaveLength(PER_SUMMARY)
    expect(html).toContain('And 3 more.')
  })

  it('keeps going when one email fails', async () => {
    prisma.notification.findMany.mockResolvedValue([note('u1', 'One'), note('u2', 'Two')])
    prisma.user.findMany.mockResolvedValue([
      { id: 'u1', email: 'one@example.test', name: 'A' },
      { id: 'u2', email: 'two@example.test', name: 'B' },
    ])
    emailService.sendEmail.mockRejectedValueOnce(new Error('resend down'))
    const spy = jest.spyOn(console, 'error').mockImplementation(() => {})
    expect(await sendNotificationSummaries(NOW)).toEqual({ sent: 1, skipped: 1 })
    spy.mockRestore()
  })

  it('stops sending once the deadline has passed', async () => {
    prisma.notification.findMany.mockResolvedValue([note('u1', 'One')])
    prisma.user.findMany.mockResolvedValue([{ id: 'u1', email: 'one@example.test', name: 'A' }])
    expect(await sendNotificationSummaries(NOW, Date.now() - 1)).toEqual({ sent: 0, skipped: 1 })
    expect(emailService.sendEmail).not.toHaveBeenCalled()
  })
})

describe('email preferences from Settings', () => {
  it('defaults the summary to off when no row exists', async () => {
    prisma.emailPreference.findUnique.mockResolvedValue(null)
    expect(await getEmailPreferences('u1')).toEqual({
      alerts: true,
      digest: true,
      notifications: false,
    })
  })

  it('creates the row with a token hash on first save and only touches the summary', async () => {
    await setEmailPreference('u1', 'notifications', true)
    const arg = prisma.emailPreference.upsert.mock.calls[0][0]
    expect(arg.where).toEqual({ userId: 'u1' })
    expect(arg.create).toEqual(expect.objectContaining({ userId: 'u1', notificationEmails: true }))
    expect(arg.create.unsubscribeTokenHash).toMatch(/^[0-9a-f]{64}$/)
    expect(arg.update).toEqual({ notificationEmails: true })
  })
})
