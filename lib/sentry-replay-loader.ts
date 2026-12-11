/**
 * Runs Sentry Session Replay only while the visitor allows the "analytics"
 * cookie category, and downloads the replay code only when it is needed.
 *
 * The recorder (rrweb plus Sentry's replay container) is large, so
 * instrumentation-client.ts passes a `load` function that does a dynamic
 * import(). The bundler emits that code as its own chunk under /_next/static
 * (same origin, so the CSP needs no new host) and the browser fetches it only
 * after the visitor says yes. Visitors who never opt in never download it.
 *
 * The guard logic lives here, free of Sentry imports, so it can be unit-tested:
 * - nothing is downloaded or recorded without consent;
 * - one integration at most, however many consent events arrive while the
 *   chunk is still downloading;
 * - consent withdrawn mid-download: the integration is never registered;
 * - withdrawing stops recording; saying yes again starts it again once every
 *   stop still running has finished (buffer mode, as on page load, never
 *   whole-session recording);
 * - a failed download (offline) is swallowed, and the next yes tries again.
 */

import { CONSENT_CHANGED_EVENT, hasConsent, type ConsentChoices } from '@/lib/consent'

/** The parts of Sentry's Replay integration this module drives. */
export interface ReplayControls {
  startBuffering(): void
  stop(): Promise<void>
  /** 'buffer' or 'session' while recording, undefined once stopped. */
  getRecordingMode(): string | undefined
}

export interface ReplayLoaderOptions<R extends ReplayControls> {
  /** Downloads the replay code and resolves to a function that builds the integration. */
  load: () => Promise<() => R>
  /** Adds a built integration to the Sentry client, which starts it (Sentry.addIntegration). */
  register: (replay: R) => void
  /** A Replay integration the Sentry client already has, if any. */
  getRegistered?: () => R | undefined
}

export interface ReplayLoader {
  /** Analytics allowed: download once, then record. Never rejects. */
  enable(): Promise<void>
  /** Analytics refused: stop recording; a download still in flight won't start it. */
  disable(): void
}

export function createReplayLoader<R extends ReplayControls>({
  load,
  register,
  getRegistered = () => undefined,
}: ReplayLoaderOptions<R>): ReplayLoader {
  let wanted = false
  let replay: R | undefined
  let loading = false
  let attempt: Promise<void> = Promise.resolve()
  let stopping: Promise<void> = Promise.resolve()

  async function loadAndRegister(): Promise<void> {
    loading = true
    try {
      const build = await load()
      if (!wanted) return // consent withdrawn while the chunk downloaded
      const created = build()
      register(created) // Sentry sets it up and starts buffering straight away
      replay = created
    } catch {
      // Offline, blocked or failed to start: leave replay off. The next yes tries again.
    } finally {
      loading = false
    }
  }

  async function restart(current: R): Promise<void> {
    await stopping // let every earlier withdrawal finish its clean-up first
    try {
      if (wanted && !current.getRecordingMode()) current.startBuffering()
    } catch {
      // Could not restart: leave replay off rather than break the page.
    }
  }

  return {
    enable() {
      wanted = true
      replay ??= getRegistered()
      if (replay) return restart(replay)
      if (!loading) attempt = loadAndRegister()
      return attempt
    },
    disable() {
      wanted = false
      replay ??= getRegistered()
      if (!replay) return
      // In session mode (after an error) stop() first uploads the last segment,
      // then clears the buffer and session; a second stop() during that upload
      // returns at once. So chain the stops: a later yes waits for all of them.
      stopping = Promise.all([stopping, replay.stop().catch(() => {})]).then(() => {})
    },
  }
}

/**
 * Starts replay now if the visitor already allowed analytics, then follows
 * every later change of mind. Returns a function that stops listening.
 */
export function followAnalyticsConsent(loader: ReplayLoader): () => void {
  const onChange = (event: Event) => {
    const choices = (event as CustomEvent<ConsentChoices | undefined>).detail
    if (choices?.analytics) void loader.enable()
    else loader.disable()
  }
  window.addEventListener(CONSENT_CHANGED_EVENT, onChange)
  if (hasConsent('analytics')) void loader.enable()
  return () => window.removeEventListener(CONSENT_CHANGED_EVENT, onChange)
}
