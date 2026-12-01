/**
 * @jest-environment jsdom
 */

import { clearPrefetch, prefetchJson, takeJson } from '@/lib/client/prefetch'
import { invalidateUserCache, loadSessionUser } from '@/lib/hooks/useUser'

const ok = (body: unknown) =>
  Promise.resolve({ ok: true, json: () => Promise.resolve(body) } as Response)

let fetchMock: jest.Mock
beforeEach(() => {
  fetchMock = jest.fn()
  global.fetch = fetchMock as unknown as typeof fetch
  clearPrefetch()
  invalidateUserCache()
})
afterEach(() => {
  jest.useRealTimers()
})

describe('prefetchJson / takeJson', () => {
  it('hands the early request to the component instead of starting another', async () => {
    fetchMock.mockReturnValue(ok({ value: 1 }))
    prefetchJson('/api/career/readiness')
    expect(await takeJson('/api/career/readiness')).toEqual({ value: 1 })
    expect(fetchMock).toHaveBeenCalledTimes(1)
  })

  it('uses a prefetched answer only once, so reloads fetch fresh', async () => {
    fetchMock.mockReturnValue(ok({ value: 1 }))
    prefetchJson('/api/jobs/tracker')
    await takeJson('/api/jobs/tracker')
    await takeJson('/api/jobs/tracker')
    expect(fetchMock).toHaveBeenCalledTimes(2)
  })

  it('fetches normally when nothing was prefetched', async () => {
    fetchMock.mockReturnValue(ok({ jobs: [] }))
    expect(await takeJson('/api/jobs/tracker')).toEqual({ jobs: [] })
    expect(fetchMock).toHaveBeenCalledTimes(1)
  })

  it('ignores a prefetch that has gone stale', async () => {
    jest.useFakeTimers()
    fetchMock.mockReturnValue(ok({ value: 1 }))
    prefetchJson('/api/career/readiness')
    jest.advanceTimersByTime(11_000)
    await takeJson('/api/career/readiness')
    expect(fetchMock).toHaveBeenCalledTimes(2)
  })

  it('does not start the same prefetch twice', () => {
    fetchMock.mockReturnValue(ok({}))
    prefetchJson('/api/career/readiness')
    prefetchJson('/api/career/readiness')
    expect(fetchMock).toHaveBeenCalledTimes(1)
  })

  it('reports errors from the server', async () => {
    fetchMock.mockReturnValue(
      Promise.resolve({ ok: false, json: () => Promise.resolve({ error: 'Nope' }) } as Response)
    )
    await expect(takeJson('/api/jobs/tracker')).rejects.toThrow('Nope')
  })
})

describe('loadSessionUser', () => {
  const user = { id: 'u1', email: 'a@b.co', name: 'A' }

  it('shares one session request between callers that ask at once', async () => {
    fetchMock.mockReturnValue(ok({ user }))
    const [a, b, c] = await Promise.all([loadSessionUser(), loadSessionUser(), loadSessionUser()])
    expect(a).toEqual(user)
    expect(b).toEqual(user)
    expect(c).toEqual(user)
    expect(fetchMock).toHaveBeenCalledTimes(1)
  })

  it('reuses a recent answer, and asks again once it is old', async () => {
    jest.useFakeTimers()
    fetchMock.mockReturnValue(ok({ user }))
    await loadSessionUser()
    await loadSessionUser()
    expect(fetchMock).toHaveBeenCalledTimes(1)
    jest.advanceTimersByTime(16_000)
    await loadSessionUser()
    expect(fetchMock).toHaveBeenCalledTimes(2)
  })

  it('asks again after sign-in or sign-out clears the cache', async () => {
    fetchMock.mockReturnValue(ok({ user }))
    await loadSessionUser()
    invalidateUserCache()
    fetchMock.mockReturnValue(ok({ user: null }))
    expect(await loadSessionUser()).toBeNull()
    expect(fetchMock).toHaveBeenCalledTimes(2)
  })

  it('treats a failed request as signed out', async () => {
    fetchMock.mockReturnValue(Promise.reject(new Error('offline')))
    expect(await loadSessionUser()).toBeNull()
  })
})
