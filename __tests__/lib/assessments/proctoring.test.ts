/**
 * @jest-environment node
 */

import { MemoryAssessmentStore } from '@/lib/assessments/store'
import type { AttemptEventRecord } from '@/lib/assessments/store'
import {
  AssessmentError,
  attemptView,
  beginAttempt,
  createAttempt,
  integrityFromEvents,
  recordEvents,
  recordSnapshot,
  type Deps,
} from '@/lib/assessments/service'
import {
  MAX_SNAPSHOTS_PER_ATTEMPT,
  MAX_SNAPSHOT_BYTES,
  cleanEventData,
  parseSnapshot,
  proctoringFlags,
  proctoringLevel,
  proctoringRequirements,
} from '@/lib/assessments/proctoring'
import { snapshotCutoff } from '@/lib/assessments/snapshot-retention'
import { toPublicCredential } from '@/lib/assessments/verify'

jest.mock('@/lib/db', () => ({ prisma: {} }))
jest.mock('@/lib/auth/session', () => ({ isGuestRequest: async () => false }))

const ENV = { ...process.env }
afterEach(() => {
  process.env = { ...ENV }
})

const ev = (type: string, data: Record<string, unknown> = {}): AttemptEventRecord => ({
  type,
  stage: 'main',
  data,
  at: new Date('2026-10-01T10:00:00Z'),
})
const locked = ev('lockdown', { fullscreen: true })
const codes = (flags: { code: string }[]) => flags.map((f) => f.code)

/** Bytes that look like a JPEG (start and end markers) of a given size. */
function fakeJpeg(size = 400): string {
  const bytes = Buffer.alloc(size, 0x11)
  bytes[0] = 0xff
  bytes[1] = 0xd8
  bytes[2] = 0xff
  bytes[size - 2] = 0xff
  bytes[size - 1] = 0xd9
  return `data:image/jpeg;base64,${bytes.toString('base64')}`
}

describe('requirements', () => {
  it('locks down Independent attempts only, and adds the camera only when switched on', () => {
    delete process.env.PROCTORING_WEBCAM
    expect(proctoringRequirements('independent')).toEqual({ lockdown: true, camera: false })
    expect(proctoringRequirements('ai_assisted')).toEqual({ lockdown: false, camera: false })
    process.env.PROCTORING_WEBCAM = 'true'
    expect(proctoringRequirements('independent')).toEqual({ lockdown: true, camera: true })
    expect(proctoringRequirements('ai_assisted')).toEqual({ lockdown: false, camera: false })
  })
})

describe('proctoringLevel', () => {
  it('reads the conditions from the event log', () => {
    expect(proctoringLevel([])).toBe('none')
    expect(proctoringLevel([ev('lockdown', { fullscreen: false })])).toBe('none')
    expect(proctoringLevel([locked])).toBe('lockdown')
    expect(proctoringLevel([locked, ev('snapshot')])).toBe('lockdown_camera')
  })
})

describe('proctoringFlags', () => {
  const lockdownOnly = { lockdown: true, camera: false }

  it('says nothing for attempts that are not locked down', () => {
    expect(
      proctoringFlags('ai_assisted', [ev('fullscreen-exit')], { lockdown: false, camera: false })
    ).toEqual([])
  })

  it('notes an Independent attempt taken without the lockdown', () => {
    expect(codes(proctoringFlags('independent', [], lockdownOnly))).toEqual(['no-lockdown'])
  })

  it('is quiet for a clean locked-down attempt', () => {
    expect(proctoringFlags('independent', [locked], lockdownOnly)).toEqual([])
  })

  it('treats a few full-screen exits as context and many as a reason to review', () => {
    const few = proctoringFlags(
      'independent',
      [locked, ev('fullscreen-exit'), ev('fullscreen-exit')],
      lockdownOnly
    )
    expect(few).toEqual([expect.objectContaining({ code: 'left-fullscreen', severity: 'info' })])
    expect(few[0].detail).toBe('Left full screen 2 times.')
    const many = Array.from({ length: 5 }, () => ev('fullscreen-exit'))
    expect(proctoringFlags('independent', [locked, ...many], lockdownOnly)[0].severity).toBe(
      'review'
    )
  })

  it('adds up time away and sends long absences to review', () => {
    const short = proctoringFlags(
      'independent',
      [locked, ev('away', { ms: 4000 }), ev('away', { ms: 6000 })],
      lockdownOnly
    )
    expect(short).toEqual([
      expect.objectContaining({
        code: 'away',
        severity: 'info',
        detail: expect.stringContaining('10 seconds'),
      }),
    ])
    const long = proctoringFlags(
      'independent',
      [locked, ev('away', { ms: 6 * 60_000 })],
      lockdownOnly
    )
    expect(long[0].severity).toBe('review')
  })

  it('reports blocked pastes, repeated blocked copies and a second screen', () => {
    const flags = proctoringFlags(
      'independent',
      [
        locked,
        ev('paste-blocked'),
        ev('copy-blocked'),
        ev('copy-blocked'),
        ev('drop-blocked'),
        ev('multi-screen'),
      ],
      lockdownOnly
    )
    expect(codes(flags)).toEqual(['paste-blocked', 'copy-blocked', 'second-screen'])
    expect(flags.find((f) => f.code === 'second-screen')?.severity).toBe('review')
  })

  it('needs snapshots when the camera was required', () => {
    const camera = { lockdown: true, camera: true }
    expect(proctoringFlags('independent', [locked], camera)).toEqual([
      expect.objectContaining({ code: 'no-camera', severity: 'review' }),
    ])
    expect(proctoringFlags('independent', [locked, ev('snapshot')], camera)).toEqual([])
    const stops = [ev('camera-off'), ev('camera-off'), ev('camera-off')]
    expect(
      proctoringFlags('independent', [locked, ev('snapshot'), ...stops], camera)[0]
    ).toMatchObject({
      code: 'camera-off',
      severity: 'review',
    })
  })
})

describe('cleanEventData', () => {
  it('keeps only known fields with the right types and bounds', () => {
    expect(
      cleanEventData({
        fullscreen: true,
        camera: 'yes',
        extended: false,
        ms: 12.6,
        html: '<b>',
        reason: 'event',
      })
    ).toEqual({ fullscreen: true, extended: false, ms: 13, reason: 'event' })
    expect(cleanEventData({ ms: -5 })).toEqual({ ms: 0 })
    expect(cleanEventData({ ms: 1e12 }).ms).toBe(3 * 3_600_000)
  })
})

describe('parseSnapshot', () => {
  it('accepts a small JPEG data URL', () => {
    expect(parseSnapshot(fakeJpeg())?.length).toBe(400)
  })

  it('refuses anything else', () => {
    expect(parseSnapshot(42)).toBeNull()
    expect(parseSnapshot('data:image/png;base64,iVBORw0KGgo=')).toBeNull()
    expect(parseSnapshot('data:image/jpeg;base64,not base64!')).toBeNull()
    expect(
      parseSnapshot(`data:image/jpeg;base64,${Buffer.alloc(400, 1).toString('base64')}`)
    ).toBeNull()
    expect(parseSnapshot(fakeJpeg(MAX_SNAPSHOT_BYTES + 10))).toBeNull()
    expect(parseSnapshot(fakeJpeg(50))).toBeNull()
  })
})

describe('service', () => {
  function setup() {
    const now = new Date('2026-10-01T10:00:00Z')
    const store = new MemoryAssessmentStore()
    const deps: Deps = { store, now: () => now }
    return { store, deps }
  }

  // One open attempt per skill per person, so each mode gets its own candidate.
  async function started(deps: Deps, mode: 'independent' | 'ai_assisted' = 'independent') {
    const userId = mode === 'independent' ? 'u1' : 'u2'
    const attempt = await createAttempt(deps, { userId, slug: 'javascript', mode })
    return beginAttempt(deps, attempt)
  }

  it('accepts lockdown events with cleaned data, and never a server-only snapshot event', async () => {
    const { store, deps } = setup()
    const attempt = await started(deps)
    const accepted = await recordEvents(deps, attempt, [
      { type: 'lockdown', fullscreen: true, camera: false, extended: false, extra: 'x' },
      { type: 'away', ms: 2500 },
      { type: 'paste-blocked', chars: 300 },
      { type: 'snapshot' },
    ])
    expect(accepted).toBe(3)
    const events = await store.listEvents(attempt.id)
    expect(events.map((e) => e.type)).toEqual(['lockdown', 'away', 'paste-blocked'])
    expect(events[0].data).toEqual({ fullscreen: true, camera: false, extended: false })
    expect(events[2].data).toEqual({ chars: 300 })
  })

  it('tells the browser what the attempt requires', async () => {
    const { deps } = setup()
    delete process.env.PROCTORING_WEBCAM
    const view = await attemptView(deps, await started(deps))
    expect(view.proctoring).toEqual({ lockdown: true, camera: false })
    const assisted = await attemptView(deps, await started(deps, 'ai_assisted'))
    expect(assisted.proctoring).toEqual({ lockdown: false, camera: false })
  })

  it('ignores the candidate moving their own text around under the lockdown', () => {
    const attempt = { startedAt: null, submissions: {} }
    const bigPaste = ev('paste', { chars: 5000 })
    expect(codes(integrityFromEvents('independent', [bigPaste], attempt))).toContain('large-paste')
    expect(codes(integrityFromEvents('independent', [locked, bigPaste], attempt))).not.toContain(
      'large-paste'
    )
  })

  it('refuses snapshots while camera proctoring is off', async () => {
    const { deps } = setup()
    delete process.env.PROCTORING_WEBCAM
    const attempt = await started(deps)
    await expect(recordSnapshot(deps, attempt, { image: fakeJpeg() })).rejects.toMatchObject({
      status: 404,
    })
  })

  it('stores snapshots for camera-proctored Independent attempts only', async () => {
    const { store, deps } = setup()
    process.env.PROCTORING_WEBCAM = 'true'
    const attempt = await started(deps)
    expect(await recordSnapshot(deps, attempt, { image: fakeJpeg(), reason: 'event' })).toEqual({
      stored: true,
    })
    const snaps = await store.listSnapshots(attempt.id)
    expect(snaps).toEqual([expect.objectContaining({ reason: 'event' })])
    expect((await store.getSnapshot(snaps[0].id))?.image.length).toBe(400)
    expect((await store.listEvents(attempt.id)).map((e) => e.type)).toEqual(['snapshot'])

    await expect(recordSnapshot(deps, attempt, { image: 'nope' })).rejects.toBeInstanceOf(
      AssessmentError
    )
    const assisted = await started(deps, 'ai_assisted')
    await expect(recordSnapshot(deps, assisted, { image: fakeJpeg() })).rejects.toMatchObject({
      status: 404,
    })
  })

  it('stops storing snapshots at the per-attempt cap', async () => {
    const { store, deps } = setup()
    process.env.PROCTORING_WEBCAM = 'true'
    const attempt = await started(deps)
    await store.addEvents(
      attempt.id,
      Array.from({ length: MAX_SNAPSHOTS_PER_ATTEMPT }, () => ev('snapshot'))
    )
    expect(await recordSnapshot(deps, attempt, { image: fakeJpeg() })).toEqual({ stored: false })
    expect(await store.listSnapshots(attempt.id)).toEqual([])
  })
})

describe('public credential', () => {
  const credential = {
    id: 'NX-AAAA-BBBB-CCCC',
    userId: 'u1',
    attemptId: 'a1',
    slug: 'sql',
    skillName: 'SQL',
    level: 'Working level',
    identityLevel: 'A_SELF_ASSERTED' as const,
    score: 80,
    rubricId: 'sql-core',
    rubricVersion: 1,
    challengeId: 'sales-cleanup',
    challengeVersion: 1,
    status: 'ACTIVE' as const,
    issuedAt: new Date('2026-10-01'),
    expiresAt: new Date('2028-10-01'),
    revokedAt: null,
    revokedReason: null,
  }
  const holder = { name: 'A', profilePath: null }
  const now = new Date('2026-11-01')

  it('shows the conditions of an Independent credential, not the counts', () => {
    const pub = toPublicCredential({ ...credential, mode: 'independent' }, holder, now, 'lockdown')
    expect(pub.proctoring).toEqual(
      expect.objectContaining({ level: 'lockdown', label: 'Browser lockdown' })
    )
    // Conditions only: no event counts or per-person signals.
    expect(JSON.stringify(pub)).not.toMatch(/paste-blocked|"away"|fullscreen-exit|\d+ times/)
  })

  it('shows nothing for AI-assisted credentials', () => {
    const pub = toPublicCredential({ ...credential, mode: 'ai_assisted' }, holder, now, 'lockdown')
    expect(pub.proctoring).toBeNull()
  })
})

describe('retention', () => {
  it('keeps snapshots for 30 days', () => {
    expect(snapshotCutoff(new Date('2026-12-31T00:00:00Z')).toISOString()).toBe(
      '2026-12-01T00:00:00.000Z'
    )
  })
})
