/**
 * @jest-environment node
 */

import { EventEmitter } from 'node:events'
import { PassThrough } from 'node:stream'

const mockGet = jest.fn()
jest.mock('node:https', () => ({
  __esModule: true,
  default: { get: (...a: unknown[]) => mockGet(...a) },
}))

import { fetchPublicPage, FETCH_TIMEOUT_MS, MAX_FETCH_BYTES } from '@/lib/integrations/safe-fetch'

function fakeRequest(respond: (cb: (res: PassThrough) => void) => void) {
  mockGet.mockImplementation((_url: URL, _opts: unknown, cb: (res: PassThrough) => void) => {
    const req = Object.assign(new EventEmitter(), { destroy: jest.fn() })
    setImmediate(() => respond(cb))
    return req
  })
}

function response(status: number, headers: Record<string, string> = {}) {
  return Object.assign(new PassThrough(), { statusCode: status, headers })
}

describe('safe-fetch limits', () => {
  afterEach(() => {
    jest.useRealTimers()
    mockGet.mockReset()
  })

  it('stops reading at the size cap and marks the page truncated', async () => {
    fakeRequest((cb) => {
      const res = response(200, { 'content-type': 'text/html' })
      cb(res)
      res.write(Buffer.alloc(MAX_FETCH_BYTES - 10, 'a'))
      res.write(Buffer.alloc(100, 'b'))
    })
    const page = await fetchPublicPage('https://a.example.com/')
    expect(page?.truncated).toBe(true)
    expect(Buffer.byteLength(page?.body ?? '')).toBe(MAX_FETCH_BYTES)
  })

  it('gives up after the time limit when the server stalls', async () => {
    jest.useFakeTimers({ doNotFake: ['setImmediate'] })
    fakeRequest((cb) => {
      const res = response(200)
      cb(res)
      res.write('partial')
    })
    const pending = fetchPublicPage('https://a.example.com/')
    await new Promise((r) => setImmediate(r))
    jest.advanceTimersByTime(FETCH_TIMEOUT_MS + 10)
    expect(await pending).toBeNull()
  })

  it('re-checks a redirect and refuses one that leads to http or an IP address', async () => {
    fakeRequest((cb) => cb(response(302, { location: 'https://127.0.0.1/admin' })))
    expect(await fetchPublicPage('https://a.example.com/')).toBeNull()
    expect(mockGet).toHaveBeenCalledTimes(1)
  })
})
