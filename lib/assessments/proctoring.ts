/**
 * Assessment lockdown ("proctoring") for verified attempts.
 *
 * Level 1, browser lockdown: Independent attempts run full screen on a
 * desktop with one screen. Leaving full screen or the window pauses the work
 * behind a notice, pastes from outside the assessment are blocked, and every
 * one of these is logged. Nothing here can stop a determined person with a
 * second device; it makes casual cheating hard and leaves a record.
 *
 * Level 2, camera snapshots: off unless PROCTORING_WEBCAM=true. With it on,
 * Independent attempts need the camera, and a small still photo is taken
 * about every 90 seconds and when the person leaves full screen. Photos are
 * only looked at by human reviewers. Nothing analyses faces. They are deleted
 * after SNAPSHOT_RETENTION_DAYS.
 *
 * Flags never accuse: `review` sends the attempt to a person, `info` is context.
 */

import type { AssessmentMode, IntegrityFlag } from './types'
import type { AttemptEventRecord } from './store'

/** Event types the browser may send. `snapshot` is written by the server only. */
export const CLIENT_EVENT_TYPES = [
  'paste',
  'hidden',
  'visible',
  'copy',
  'blur',
  'lockdown',
  'fullscreen-exit',
  'away',
  'paste-blocked',
  'copy-blocked',
  'drop-blocked',
  'multi-screen',
  'camera-off',
] as const

export const SNAPSHOT_EVENT = 'snapshot'

/** Seconds between camera snapshots. */
export const SNAPSHOT_INTERVAL_SECONDS = 90
/** At most this many snapshots per attempt (event snapshots included). */
export const MAX_SNAPSHOTS_PER_ATTEMPT = 80
/** A snapshot is a small JPEG; anything bigger is refused. */
export const MAX_SNAPSHOT_BYTES = 60_000
export const SNAPSHOT_RETENTION_DAYS = 30

export function webcamProctoringEnabled(): boolean {
  return process.env.PROCTORING_WEBCAM === 'true'
}

/** What a verified attempt in this mode requires. Practice is never locked. */
export function proctoringRequirements(mode: AssessmentMode) {
  const lockdown = mode === 'independent'
  return { lockdown, camera: lockdown && webcamProctoringEnabled() }
}

export type ProctoringLevel = 'none' | 'lockdown' | 'lockdown_camera'

export const PROCTORING_LABELS: Record<ProctoringLevel, { label: string; detail: string }> = {
  none: {
    label: 'Not locked down',
    detail: 'Taken without the browser lockdown.',
  },
  lockdown: {
    label: 'Browser lockdown',
    detail:
      'Taken full screen on a desktop with one screen. Leaving the assessment and pastes from outside it were blocked and logged.',
  },
  lockdown_camera: {
    label: 'Browser lockdown + camera',
    detail:
      'Taken under the browser lockdown with the camera on. Snapshots were available to Nexus reviewers.',
  },
}

/** The conditions an attempt was taken under, from its event log. */
export function proctoringLevel(
  events: Pick<AttemptEventRecord, 'type' | 'data'>[]
): ProctoringLevel {
  const locked = events.some((e) => e.type === 'lockdown' && e.data?.fullscreen === true)
  if (!locked) return 'none'
  return events.some((e) => e.type === SNAPSHOT_EVENT) ? 'lockdown_camera' : 'lockdown'
}

const count = (events: AttemptEventRecord[], type: string) =>
  events.filter((e) => e.type === type).length

const plural = (n: number, word: string) => `${n} ${word}${n === 1 ? '' : 's'}`

/** Flags from the lockdown and camera signals of one attempt. */
export function proctoringFlags(
  mode: AssessmentMode,
  events: AttemptEventRecord[],
  required: { lockdown: boolean; camera: boolean }
): IntegrityFlag[] {
  if (!required.lockdown) return []
  const flags: IntegrityFlag[] = []
  const locked = events.some((e) => e.type === 'lockdown' && e.data?.fullscreen === true)
  if (!locked) {
    flags.push({
      code: 'no-lockdown',
      detail: 'Taken without the browser lockdown (an older page or an unsupported browser).',
      severity: 'info',
    })
  }

  const exits = count(events, 'fullscreen-exit')
  if (exits > 0) {
    flags.push({
      code: 'left-fullscreen',
      detail: `Left full screen ${plural(exits, 'time')}.`,
      severity: exits >= 5 && mode === 'independent' ? 'review' : 'info',
    })
  }

  const away = events.filter((e) => e.type === 'away')
  const awayMs = away.reduce((sum, e) => sum + (Number(e.data?.ms) || 0), 0)
  if (away.length > 0) {
    const seconds = Math.round(awayMs / 1000)
    flags.push({
      code: 'away',
      detail: `Away from the assessment window ${plural(away.length, 'time')}, ${seconds} seconds in total.`,
      severity: awayMs >= 5 * 60_000 ? 'review' : 'info',
    })
  }

  const blockedPastes = count(events, 'paste-blocked')
  if (blockedPastes > 0) {
    flags.push({
      code: 'paste-blocked',
      detail: `Tried to paste text from outside the assessment ${plural(blockedPastes, 'time')}; it was blocked.`,
      severity: 'info',
    })
  }

  const blockedCopies = count(events, 'copy-blocked') + count(events, 'drop-blocked')
  if (blockedCopies >= 3) {
    flags.push({
      code: 'copy-blocked',
      detail: `Tried to copy the task or drop text in ${plural(blockedCopies, 'time')}; it was blocked.`,
      severity: 'info',
    })
  }

  if (count(events, 'multi-screen') > 0) {
    flags.push({
      code: 'second-screen',
      detail: 'A second screen was connected during the attempt.',
      severity: 'review',
    })
  }

  if (required.camera) {
    const snapshots = count(events, SNAPSHOT_EVENT)
    if (snapshots === 0) {
      flags.push({
        code: 'no-camera',
        detail: 'Camera proctoring was required, but no snapshots were received.',
        severity: 'review',
      })
    }
    const off = count(events, 'camera-off')
    if (off > 0) {
      flags.push({
        code: 'camera-off',
        detail: `The camera stopped ${plural(off, 'time')} during the attempt.`,
        severity: off >= 3 ? 'review' : 'info',
      })
    }
  }
  return flags
}

/** Cleans the data a browser sends with a lockdown event. Unknown fields are dropped. */
export function cleanEventData(raw: Record<string, unknown>): Record<string, unknown> {
  const data: Record<string, unknown> = {}
  for (const key of ['fullscreen', 'camera', 'extended'] as const) {
    if (typeof raw[key] === 'boolean') data[key] = raw[key]
  }
  if (typeof raw.ms === 'number' && Number.isFinite(raw.ms)) {
    data.ms = Math.max(0, Math.min(3 * 3_600_000, Math.round(raw.ms)))
  }
  if (raw.reason === 'interval' || raw.reason === 'event') data.reason = raw.reason
  return data
}

/**
 * Decodes a snapshot sent as a data URL and checks it is a small JPEG.
 * Returns the bytes, or null when it is anything else.
 */
export function parseSnapshot(dataUrl: unknown): Buffer | null {
  if (typeof dataUrl !== 'string') return null
  const prefix = 'data:image/jpeg;base64,'
  if (!dataUrl.startsWith(prefix)) return null
  const b64 = dataUrl.slice(prefix.length)
  if (b64.length > Math.ceil((MAX_SNAPSHOT_BYTES * 4) / 3) + 4) return null
  if (!/^[A-Za-z0-9+/]+={0,2}$/.test(b64)) return null
  const bytes = Buffer.from(b64, 'base64')
  if (bytes.length < 100 || bytes.length > MAX_SNAPSHOT_BYTES) return null
  // JPEG files start with FF D8 FF and end with FF D9.
  if (bytes[0] !== 0xff || bytes[1] !== 0xd8 || bytes[2] !== 0xff) return null
  if (bytes[bytes.length - 2] !== 0xff || bytes[bytes.length - 1] !== 0xd9) return null
  return bytes
}
