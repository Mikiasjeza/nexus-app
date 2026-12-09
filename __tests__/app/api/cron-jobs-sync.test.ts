/**
 * @jest-environment node
 */

import { GET } from '@/app/api/cron/jobs-sync/route'

jest.mock('@/lib/jobs/sync', () => ({ syncJobs: jest.fn() }))
jest.mock('@/lib/jobs/alerts', () => ({ sendDueAlerts: jest.fn() }))
jest.mock('@/lib/employer/alerts', () => ({ sendDailyAlertEmails: jest.fn() }))
jest.mock('@/lib/employer/digest', () => ({ sendMonthlyDigest: jest.fn() }))
jest.mock('@/lib/email/notification-summary', () => ({ sendNotificationSummaries: jest.fn() }))

const { syncJobs } = jest.requireMock('@/lib/jobs/sync')
const { sendDueAlerts } = jest.requireMock('@/lib/jobs/alerts')
const { sendDailyAlertEmails } = jest.requireMock('@/lib/employer/alerts')
const { sendMonthlyDigest } = jest.requireMock('@/lib/employer/digest')
const { sendNotificationSummaries } = jest.requireMock('@/lib/email/notification-summary')

const call = (auth?: string) =>
  GET(
    new Request('https://app.test/api/cron/jobs-sync', {
      headers: auth ? { authorization: auth } : {},
    })
  )

beforeEach(() => {
  jest.clearAllMocks()
  process.env.CRON_SECRET = 'test-cron'
  syncJobs.mockResolvedValue({ sources: [], retired: 0, deleted: 0 })
  sendDueAlerts.mockResolvedValue({ sent: 0, skipped: 0 })
  sendDailyAlertEmails.mockResolvedValue({ sent: 0, skipped: 0 })
  sendMonthlyDigest.mockResolvedValue({ skipped: 'not in window' })
  sendNotificationSummaries.mockResolvedValue({ sent: 2, skipped: 0 })
  jest.spyOn(console, 'log').mockImplementation(() => {})
})

describe('/api/cron/jobs-sync', () => {
  it('refuses calls without the cron secret', async () => {
    expect((await call()).status).toBe(401)
    expect(sendNotificationSummaries).not.toHaveBeenCalled()
  })

  it('runs every job, including the notification summaries, with a deadline', async () => {
    const res = await call('Bearer test-cron')
    expect(res.status).toBe(200)
    const body = await res.json()
    expect(body.notificationSummaries).toEqual({ sent: 2, skipped: 0 })
    expect(body).toEqual(expect.objectContaining({ alerts: expect.anything() }))
    expect(sendDailyAlertEmails).toHaveBeenCalled()
    expect(sendMonthlyDigest).toHaveBeenCalled()
    const [, deadline] = sendNotificationSummaries.mock.calls[0]
    expect(deadline).toBeGreaterThan(Date.now())
    expect(deadline).toBeLessThanOrEqual(Date.now() + 40_000)
  })

  it('keeps the other jobs going when the summaries fail', async () => {
    sendNotificationSummaries.mockRejectedValue(new Error('db hiccup'))
    const spy = jest.spyOn(console, 'error').mockImplementation(() => {})
    const res = await call('Bearer test-cron')
    expect(res.status).toBe(200)
    const body = await res.json()
    expect(body.notificationSummaries).toEqual({ error: 'notification summaries failed' })
    expect(body.candidateAlerts).toEqual({ sent: 0, skipped: 0 })
    expect(sendMonthlyDigest).toHaveBeenCalled()
    spy.mockRestore()
  })
})
