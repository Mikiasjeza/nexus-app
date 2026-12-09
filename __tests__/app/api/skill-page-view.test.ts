/**
 * @jest-environment node
 */

import { POST } from '@/app/api/v/[id]/view/route'

jest.mock('@/lib/auth/session', () => ({ getSessionUserId: jest.fn() }))
jest.mock('@/lib/skills/link-views', () => ({ recordSkillLinkView: jest.fn() }))

const { getSessionUserId } = jest.requireMock('@/lib/auth/session') as {
  getSessionUserId: jest.Mock
}
const { recordSkillLinkView } = jest.requireMock('@/lib/skills/link-views') as {
  recordSkillLinkView: jest.Mock
}

const call = (id: string, ip = '203.0.113.1') =>
  POST(
    new Request(`https://nexus.example/api/v/${id}/view`, {
      method: 'POST',
      headers: { 'x-forwarded-for': ip },
    }),
    { params: Promise.resolve({ id }) }
  )

beforeEach(() => jest.clearAllMocks())

describe('POST /api/v/{id}/view', () => {
  it('records the view with the signed-in viewer', async () => {
    getSessionUserId.mockResolvedValue('viewer-1')
    recordSkillLinkView.mockResolvedValue('recorded')
    const res = await call('0123456789ab')
    expect(res.status).toBe(204)
    expect(recordSkillLinkView).toHaveBeenCalledWith('0123456789ab', 'viewer-1')
  })

  it('answers the same for unknown ids and failures', async () => {
    getSessionUserId.mockResolvedValue(null)
    recordSkillLinkView.mockResolvedValueOnce('not_found')
    expect((await call('ffffffffffff', '203.0.113.2')).status).toBe(204)
    recordSkillLinkView.mockRejectedValueOnce(new Error('db down'))
    jest.spyOn(console, 'error').mockImplementation(() => {})
    expect((await call('eeeeeeeeeeee', '203.0.113.2')).status).toBe(204)
  })

  it('stops counting after 10 views an hour from one address', async () => {
    getSessionUserId.mockResolvedValue(null)
    recordSkillLinkView.mockResolvedValue('recorded')
    for (let i = 0; i < 12; i++) await call('aaaaaaaaaaaa', '203.0.113.9')
    expect(recordSkillLinkView).toHaveBeenCalledTimes(10)
  })
})
