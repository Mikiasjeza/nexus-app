/**
 * @jest-environment jsdom
 */

// Jest fails a test when a promise rejection goes unhandled during it, so these
// tests also catch any rejection that escapes the loader.

import fs from 'node:fs'
import path from 'node:path'
import {
  createReplayLoader,
  followAnalyticsConsent,
  type ReplayControls,
} from '@/lib/sentry-replay-loader'
import { saveConsent } from '@/lib/consent'

/** Stands in for Sentry's Replay integration: records while `mode` is set. */
class FakeReplay implements ReplayControls {
  mode: string | undefined = undefined
  startBuffering = jest.fn(() => {
    this.mode = 'buffer'
  })
  stop = jest.fn(async () => {
    this.mode = undefined
  })
  getRecordingMode = () => this.mode
}

/**
 * Follows Sentry's own ReplayContainer (@sentry/replay 10.78.0) more closely:
 * stop() turns Replay off at once, or returns straight away if it is already
 * off. In session mode (after an error) it then uploads the last segment, and
 * only after that clears the buffer and the session.
 */
class SentryLikeReplay implements ReplayControls {
  enabled = false
  mode: 'buffer' | 'session' = 'buffer'
  buffer: object | null = null
  session: object | null = null
  upload: Promise<void> = Promise.resolve() // sending the last segment
  startBuffering = jest.fn(() => {
    if (this.enabled) return
    this.session = {}
    this.buffer = {}
    this.mode = 'buffer'
    this.enabled = true
  })
  stop = jest.fn(async () => {
    if (!this.enabled) return
    const uploadLastSegment = this.mode === 'session'
    this.enabled = false
    this.mode = 'buffer'
    if (uploadLastSegment) await this.upload
    this.buffer = null
    this.session = null
  })
  getRecordingMode = () => (this.enabled ? this.mode : undefined)
}

type Build = () => FakeReplay

type Deferred<T> = {
  promise: Promise<T>
  resolve: (value: T) => void
  reject: (reason?: unknown) => void
}

function deferred<T>(): Deferred<T> {
  let resolve!: (value: T) => void
  let reject!: (reason?: unknown) => void
  const promise = new Promise<T>((res, rej) => {
    resolve = res
    reject = rej
  })
  return { promise, resolve, reject }
}

const settle = () => new Promise((resolve) => setTimeout(resolve, 0))
const allow = () => saveConsent({ analytics: true })
const refuse = () => saveConsent({ analytics: false })
const cleanups: Array<() => void> = []

/** A loader wired to the consent events, whose downloads finish when the test says so. */
function setup(options: { getRegistered?: () => FakeReplay | undefined } = {}) {
  const downloads: Deferred<Build>[] = []
  const registered: FakeReplay[] = []
  const load = jest.fn(() => {
    const download = deferred<Build>()
    downloads.push(download)
    return download.promise
  })
  const loader = createReplayLoader<FakeReplay>({
    load,
    register: (replay) => {
      replay.mode = 'buffer' // Sentry starts buffering as soon as it is added
      registered.push(replay)
    },
    ...options,
  })
  cleanups.push(followAnalyticsConsent(loader))
  const finishDownload = async () => {
    downloads[downloads.length - 1].resolve(() => new FakeReplay())
    await settle()
  }
  const failDownload = async () => {
    downloads[downloads.length - 1].reject(new Error('Failed to load chunk (offline)'))
    await settle()
  }
  return { load, loader, registered, finishDownload, failDownload }
}

beforeEach(() => window.localStorage.clear())
afterEach(() => cleanups.splice(0).forEach((stopListening) => stopListening()))

describe('Sentry Replay loader', () => {
  it('downloads nothing and records nothing without consent', async () => {
    const { load, registered } = setup()
    await settle()
    refuse()
    await settle()
    expect(load).not.toHaveBeenCalled()
    expect(registered).toHaveLength(0)
  })

  it('starts on page load when the visitor already allowed analytics', async () => {
    allow() // stored on an earlier visit, before anything listens
    const { load, registered, finishDownload } = setup()
    expect(load).toHaveBeenCalledTimes(1)
    await finishDownload()
    expect(registered).toHaveLength(1)
    expect(registered[0].getRecordingMode()).toBe('buffer')
  })

  it('starts when the visitor allows analytics later', async () => {
    const { load, registered, finishDownload } = setup()
    expect(load).not.toHaveBeenCalled()
    allow()
    expect(load).toHaveBeenCalledTimes(1)
    await finishDownload()
    expect(registered).toHaveLength(1)
    expect(registered[0].getRecordingMode()).toBe('buffer')
  })

  it('downloads and registers once, however many consent events arrive', async () => {
    const { load, registered, finishDownload } = setup()
    allow()
    allow()
    allow() // all while the chunk is still downloading
    expect(load).toHaveBeenCalledTimes(1)
    await finishDownload()
    allow()
    allow() // and after it is running
    await settle()
    expect(load).toHaveBeenCalledTimes(1)
    expect(registered).toHaveLength(1)
    expect(registered[0].startBuffering).not.toHaveBeenCalled()
  })

  it('never starts if consent is withdrawn while the chunk downloads', async () => {
    const { load, registered, finishDownload } = setup()
    allow()
    refuse()
    await finishDownload()
    expect(registered).toHaveLength(0)

    allow() // a later yes still works
    expect(load).toHaveBeenCalledTimes(2)
    await finishDownload()
    expect(registered).toHaveLength(1)
  })

  it('starts once if the visitor says no then yes again during one download', async () => {
    const { load, registered, finishDownload } = setup()
    allow()
    refuse()
    allow()
    expect(load).toHaveBeenCalledTimes(1)
    await finishDownload()
    expect(registered).toHaveLength(1)
  })

  it('stops on withdrawal and records again when the visitor says yes again', async () => {
    const { load, registered, finishDownload } = setup()
    allow()
    await finishDownload()
    const [replay] = registered

    refuse()
    await settle()
    expect(replay.stop).toHaveBeenCalledTimes(1)
    expect(replay.getRecordingMode()).toBeUndefined()

    allow()
    await settle()
    expect(replay.startBuffering).toHaveBeenCalledTimes(1) // buffer mode, never whole sessions
    expect(replay.getRecordingMode()).toBe('buffer')
    expect(load).toHaveBeenCalledTimes(1)
    expect(registered).toHaveLength(1)
  })

  it('waits for a slow stop to finish before recording again', async () => {
    const { registered, finishDownload } = setup()
    allow()
    await finishDownload()
    const [replay] = registered
    const stopped = deferred<void>()
    replay.stop.mockImplementationOnce(async () => {
      await stopped.promise // e.g. sending the last segment
      replay.mode = undefined
    })

    refuse()
    allow()
    await settle()
    expect(replay.startBuffering).not.toHaveBeenCalled()

    stopped.resolve()
    await settle()
    expect(replay.startBuffering).toHaveBeenCalledTimes(1)
    expect(replay.getRecordingMode()).toBe('buffer')
  })

  it('stays off if the visitor says no again while an earlier stop is still running', async () => {
    const { registered, finishDownload } = setup()
    allow()
    await finishDownload()
    const [replay] = registered
    const stopped = deferred<void>()
    replay.stop.mockImplementationOnce(async () => {
      await stopped.promise // e.g. sending the last segment
      replay.mode = undefined
    })

    refuse()
    allow() // waits for that stop to finish
    refuse() // and the visitor says no again before it does
    stopped.resolve()
    await settle()
    expect(replay.startBuffering).not.toHaveBeenCalled()
    expect(replay.getRecordingMode()).toBeUndefined()
  })

  it('waits for every stop still running: no, yes, no, yes during an upload keeps recording', async () => {
    const registered: SentryLikeReplay[] = []
    const loader = createReplayLoader<SentryLikeReplay>({
      load: async () => () => new SentryLikeReplay(),
      register: (replay) => {
        replay.startBuffering() // Sentry starts buffering as soon as it is added
        registered.push(replay)
      },
    })
    cleanups.push(followAnalyticsConsent(loader))
    allow()
    await settle()
    const [replay] = registered
    replay.mode = 'session' // an error happened, so Replay now records the session
    const upload = deferred<void>()
    replay.upload = upload.promise

    refuse() // this stop uploads the last segment, then clears the buffer
    allow()
    refuse() // this stop returns at once: Replay is already off
    allow()
    await settle()
    expect(replay.startBuffering).toHaveBeenCalledTimes(1) // not restarted mid-upload

    upload.resolve()
    await settle()
    expect(replay.getRecordingMode()).toBe('buffer')
    expect(replay.buffer).not.toBeNull() // recording into a live buffer
    expect(replay.session).not.toBeNull()
  })

  it('records again on the next yes, even if stopping failed', async () => {
    const { loader, registered, finishDownload } = setup()
    allow()
    await finishDownload()
    const [replay] = registered
    replay.stop.mockImplementationOnce(async () => {
      replay.mode = undefined
      throw new Error('Could not upload the last segment')
    })

    refuse()
    await settle()
    await expect(loader.enable()).resolves.toBeUndefined() // the next yes
    expect(replay.startBuffering).toHaveBeenCalledTimes(1)
    expect(replay.getRecordingMode()).toBe('buffer')
  })

  it('survives a failed download (offline) and retries on the next yes', async () => {
    const { load, loader, registered, finishDownload, failDownload } = setup()
    allow()
    const attempt = loader.enable() // joins the download the event started
    await failDownload()
    await expect(attempt).resolves.toBeUndefined()
    expect(registered).toHaveLength(0)

    allow()
    expect(load).toHaveBeenCalledTimes(2)
    await finishDownload()
    expect(registered).toHaveLength(1)
  })

  it('never rejects, even if Replay throws while starting', async () => {
    const loader = createReplayLoader<FakeReplay>({
      load: async () => () => {
        throw new Error('Multiple Sentry Session Replay instances are not supported')
      },
      register: jest.fn(),
    })
    await expect(loader.enable()).resolves.toBeUndefined()
  })

  it('never rejects, even if Replay throws while restarting', async () => {
    const { loader, registered, finishDownload } = setup()
    allow()
    await finishDownload()
    const [replay] = registered
    refuse()
    await settle()
    replay.startBuffering.mockImplementationOnce(() => {
      throw new Error('Replay could not restart')
    })

    await expect(loader.enable()).resolves.toBeUndefined()
    expect(replay.getRecordingMode()).toBeUndefined() // left off; the page carries on

    await expect(loader.enable()).resolves.toBeUndefined() // the next yes tries again
    expect(replay.getRecordingMode()).toBe('buffer')
  })

  it('reuses a Replay integration the Sentry client already has', async () => {
    const existing = new FakeReplay()
    existing.mode = 'buffer'
    const { load, registered } = setup({ getRegistered: () => existing })
    allow()
    await settle()
    expect(load).not.toHaveBeenCalled()
    expect(registered).toHaveLength(0)

    refuse()
    await settle()
    expect(existing.stop).toHaveBeenCalledTimes(1)
    expect(existing.getRecordingMode()).toBeUndefined()
  })

  it('stops a Replay integration the Sentry client already has, even before any yes', async () => {
    const existing = new FakeReplay()
    existing.mode = 'buffer'
    const { load } = setup({ getRegistered: () => existing })
    refuse()
    await settle()
    expect(existing.stop).toHaveBeenCalledTimes(1)
    expect(existing.getRecordingMode()).toBeUndefined()
    expect(load).not.toHaveBeenCalled()
  })

  it('stops following consent once unsubscribed', () => {
    const loader = { enable: jest.fn(async () => {}), disable: jest.fn() }
    const stopListening = followAnalyticsConsent(loader)
    stopListening()
    allow()
    refuse()
    expect(loader.enable).not.toHaveBeenCalled()
    expect(loader.disable).not.toHaveBeenCalled()
  })
})

describe('instrumentation-client.ts', () => {
  it('reaches Replay only through the dynamic import, so pages do not ship it', () => {
    const code = fs
      .readFileSync(path.resolve(__dirname, '../../instrumentation-client.ts'), 'utf8')
      .replace(/\/\*[\s\S]*?\*\/|\/\/.*$/gm, '') // ignore comments
    expect(code).toContain("await import('@/lib/sentry-replay-integration')")
    expect(code).not.toMatch(/\bgetReplay\b|Sentry\.replayIntegration\b/)
    expect(code).not.toMatch(/^import (?!type\b).*sentry-replay-integration/m)
  })
})
