/**
 * @jest-environment node
 */

import { GET, PUT } from '@/app/api/email/preferences/route'

jest.mock('@/lib/auth/session', () => ({
  getSessionUserId: jest.fn(),
  isGuestRequest: jest.fn(async () => false),
}))
jest.mock('@/lib/email/preferences', () => ({
  getEmailPreferences: jest.fn(),
  setEmailPreference: jest.fn(),
}))

const session = jest.requireMock('@/lib/auth/session')
const prefs = jest.requireMock('@/lib/email/preferences')

const put = (body: unknown) =>
  PUT(
    new Request('https://app.test/api/email/preferences', {
      method: 'PUT',
      body: JSON.stringify(body),
    })
  )

beforeEach(() => {
  jest.clearAllMocks()
  session.getSessionUserId.mockResolvedValue('u1')
  session.isGuestRequest.mockResolvedValue(false)
})

describe('/api/email/preferences', () => {
  it('needs a session', async () => {
    session.getSessionUserId.mockResolvedValue(null)
    expect((await GET()).status).toBe(401)
    expect((await put({ notificationEmails: true })).status).toBe(401)
    expect(prefs.setEmailPreference).not.toHaveBeenCalled()
  })

  it('reads the summary switch', async () => {
    prefs.getEmailPreferences.mockResolvedValue({ alerts: true, digest: true, notifications: true })
    const res = await GET()
    expect(await res.json()).toEqual({ notificationEmails: true })
  })

  it('saves the summary switch', async () => {
    const res = await put({ notificationEmails: true })
    expect(res.status).toBe(200)
    expect(prefs.setEmailPreference).toHaveBeenCalledWith('u1', 'notifications', true)
  })

  it('rejects anything but true or false', async () => {
    expect((await put({ notificationEmails: 'yes' })).status).toBe(400)
    expect((await put({})).status).toBe(400)
    expect(prefs.setEmailPreference).not.toHaveBeenCalled()
  })

  it('is read-only in guest preview', async () => {
    session.isGuestRequest.mockResolvedValue(true)
    expect((await put({ notificationEmails: true })).status).toBe(403)
    expect(prefs.setEmailPreference).not.toHaveBeenCalled()
  })
})
