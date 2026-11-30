'use client'

/**
 * Browser lockdown for verified Independent attempts (see lib/assessments/proctoring.ts).
 *
 * LockdownPrecheck runs before the clock starts: desktop, full screen, one
 * screen, consent, and the camera when camera proctoring is on.
 * LockdownGuard wraps the workspace: it keeps the page full screen, blocks
 * pastes and drops from outside and copying the task, logs leaving the
 * window, and takes camera snapshots. Nothing here stops a second device;
 * it makes casual cheating hard and leaves a record for reviewers.
 */

import { useCallback, useEffect, useRef, useState } from 'react'
import Button from '@/components/UI/Button'
import type { IntegrityEvent } from '@/lib/api/assessments'
import { ClipboardMemory, isEditableTarget, selectedText } from '@/lib/assessments/clipboard-guard'
import { SNAPSHOT_INTERVAL_SECONDS, SNAPSHOT_RETENTION_DAYS } from '@/lib/assessments/proctoring'

type SnapshotReason = 'interval' | 'event'

/** Chromium exposes whether a second screen is attached; other browsers don't say. */
function hasExtraScreen(): boolean | null {
  const s = window.screen as Screen & { isExtended?: boolean }
  return typeof s.isExtended === 'boolean' ? s.isExtended : null
}

function isPhoneOrTablet(): boolean {
  const coarse = window.matchMedia?.('(pointer: coarse)').matches ?? false
  return coarse && Math.min(window.screen.width, window.screen.height) < 900
}

const isFullscreen = () => Boolean(document.fullscreenElement)

/**
 * Asks for full screen. Some embedded and in-app browsers never answer, so
 * after a few seconds without an answer this gives up and the page says so.
 */
async function enterFullscreen(timeoutMs = 4000): Promise<boolean> {
  if (isFullscreen()) return true
  try {
    const request = document.documentElement
      .requestFullscreen({ navigationUI: 'hide' })
      .then(() => true)
    const timeout = new Promise<boolean>((resolve) => setTimeout(() => resolve(false), timeoutMs))
    return (await Promise.race([request, timeout])) || isFullscreen()
  } catch {
    return false
  }
}

async function openCamera(): Promise<MediaStream> {
  return navigator.mediaDevices.getUserMedia({
    video: { width: { ideal: 640 }, height: { ideal: 480 }, facingMode: 'user' },
    audio: false,
  })
}

const stopStream = (stream: MediaStream | null) => stream?.getTracks().forEach((t) => t.stop())
const isLive = (stream: MediaStream | null) =>
  Boolean(stream?.getVideoTracks().some((t) => t.readyState === 'live'))

/** A small JPEG of the current camera frame, or null when there is no frame yet. */
function grabFrame(video: HTMLVideoElement): string | null {
  if (!video.videoWidth || !video.videoHeight) return null
  const canvas = document.createElement('canvas')
  canvas.width = 320
  canvas.height = Math.round((320 * video.videoHeight) / video.videoWidth)
  const ctx = canvas.getContext('2d')
  if (!ctx) return null
  ctx.drawImage(video, 0, 0, canvas.width, canvas.height)
  const url = canvas.toDataURL('image/jpeg', 0.6)
  return url.startsWith('data:image/jpeg') ? url : null
}

function CameraPreview({ stream, className = '' }: { stream: MediaStream; className?: string }) {
  const ref = useRef<HTMLVideoElement>(null)
  useEffect(() => {
    if (ref.current) ref.current.srcObject = stream
  }, [stream])
  return (
    <video
      ref={ref}
      autoPlay
      muted
      playsInline
      aria-label="Your camera"
      className={`-scale-x-100 rounded-lg bg-black object-cover ${className}`}
    />
  )
}

// ─── Before the clock starts ─────────────────────────────────────────────

export function LockdownPrecheck({
  camera,
  busy,
  onStart,
}: {
  camera: boolean
  busy: boolean
  /** Called after full screen is on (and the camera, when required). */
  onStart: (stream: MediaStream | null) => Promise<void>
}) {
  const [checks, setChecks] = useState<{
    desktop: boolean
    fullscreen: boolean
    extraScreen: boolean | null
    cameraApi: boolean
  } | null>(null)
  const [agreed, setAgreed] = useState(false)
  const [stream, setStream] = useState<MediaStream | null>(null)
  const [error, setError] = useState<string | null>(null)
  const handedOver = useRef(false)

  const runChecks = useCallback(() => {
    setChecks({
      desktop: !isPhoneOrTablet(),
      fullscreen: Boolean(document.fullscreenEnabled),
      extraScreen: hasExtraScreen(),
      cameraApi: Boolean(navigator.mediaDevices?.getUserMedia),
    })
  }, [])

  useEffect(() => {
    runChecks()
    const s = window.screen as Screen & EventTarget
    s.addEventListener?.('change', runChecks)
    return () => s.removeEventListener?.('change', runChecks)
  }, [runChecks])

  // A camera turned on here but never handed to the attempt is switched off.
  useEffect(
    () => () => {
      if (!handedOver.current) stopStream(stream)
    },
    [stream]
  )

  if (!checks) return null

  const turnOnCamera = async () => {
    setError(null)
    try {
      setStream(await openCamera())
    } catch {
      setError(
        'The camera didn’t turn on. Allow camera access for nexusverified.com in your browser, then try again.'
      )
    }
  }

  const start = async () => {
    setError(null)
    if (!(await enterFullscreen())) {
      setError(
        'Full screen didn’t turn on. Allow it for this site and try again, or use a current Chrome, Edge, Firefox or Safari (not an in-app browser).'
      )
      return
    }
    handedOver.current = true
    try {
      await onStart(stream)
    } catch {
      handedOver.current = false
      if (isFullscreen()) await document.exitFullscreen().catch(() => undefined)
    }
  }

  const items: { label: string; ok: boolean; note?: string }[] = [
    {
      label: 'A desktop or laptop computer',
      ok: checks.desktop,
      note: 'Phones and tablets can’t run the lockdown.',
    },
    {
      label: 'A browser that can go full screen',
      ok: checks.fullscreen,
      note: 'Use a current Chrome, Edge, Firefox or Safari.',
    },
    {
      label:
        checks.extraScreen === null ? 'One screen (please disconnect extra screens)' : 'One screen',
      ok: checks.extraScreen !== true,
      note: 'Disconnect the extra screen, then this updates.',
    },
  ]
  if (camera) {
    items.push({
      label: 'A camera',
      ok: checks.cameraApi && isLive(stream),
      note: checks.cameraApi ? 'Turn it on below.' : 'This browser can’t use a camera.',
    })
  }
  const ready = items.every((i) => i.ok) && agreed

  return (
    <section aria-labelledby="lockdown-heading" className="mt-10 border-t border-line pt-8">
      <h2 id="lockdown-heading" className="text-base font-medium">
        Lockdown check
      </h2>
      <ul className="mt-4 space-y-2 text-sm">
        {items.map((item) => (
          <li key={item.label} className="flex gap-3">
            <span aria-hidden className={item.ok ? 'text-verified-ink' : 'text-caution'}>
              {item.ok ? '✓' : '•'}
            </span>
            <span>
              {item.label}
              <span className="sr-only">{item.ok ? ': ready' : ': not ready'}</span>
              {!item.ok && item.note && <span className="block text-ink-muted">{item.note}</span>}
            </span>
          </li>
        ))}
      </ul>

      {camera && checks.cameraApi && (
        <div className="mt-6 flex flex-wrap items-center gap-4">
          {stream && isLive(stream) ? (
            <CameraPreview stream={stream} className="h-24 w-32" />
          ) : (
            <Button variant="secondary" onClick={turnOnCamera}>
              Turn on camera
            </Button>
          )}
          <p className="max-w-md text-sm text-ink-muted">
            A still photo is taken about every {SNAPSHOT_INTERVAL_SECONDS} seconds and when you
            leave full screen. Only Nexus reviewers see them, nothing analyses your face, and they
            are deleted after {SNAPSHOT_RETENTION_DAYS} days.
          </p>
        </div>
      )}

      <label className="mt-6 flex items-start gap-3 text-sm text-ink-muted">
        <input
          type="checkbox"
          className="mt-1"
          checked={agreed}
          onChange={(e) => setAgreed(e.target.checked)}
        />
        <span>
          I understand the assessment runs full screen. Leaving full screen or the window pauses my
          work while the clock keeps running, pastes from outside are blocked, and these are
          recorded for reviewers
          {camera ? ', along with camera snapshots' : ''}.
        </span>
      </label>

      {error && (
        <p role="alert" className="mt-4 text-sm text-critical">
          {error}
        </p>
      )}

      <div className="mt-6">
        <Button onClick={start} isLoading={busy} disabled={!ready}>
          Enter full screen and start
        </Button>
      </div>
    </section>
  )
}

// ─── While the attempt runs ──────────────────────────────────────────────

export function LockdownGuard({
  camera,
  stream,
  onStream,
  record,
  snapshot,
  children,
}: {
  camera: boolean
  stream: MediaStream | null
  onStream: (stream: MediaStream | null) => void
  record: (event: IntegrityEvent) => void
  snapshot: (image: string, reason: SnapshotReason) => void
  children: React.ReactNode
}) {
  const [fullscreen, setFullscreen] = useState(false)
  const [extraScreen, setExtraScreen] = useState(false)
  const [cameraLive, setCameraLive] = useState(isLive(stream))
  const [notice, setNotice] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)

  const recordRef = useRef(record)
  recordRef.current = record
  const snapshotRef = useRef(snapshot)
  snapshotRef.current = snapshot
  const videoRef = useRef<HTMLVideoElement>(null)
  const memory = useRef(new ClipboardMemory())
  const lockdownLogged = useRef(false)
  const lastEventShot = useRef(0)

  const flash = useCallback((text: string) => setNotice(text), [])
  useEffect(() => {
    if (!notice) return
    const t = setTimeout(() => setNotice(null), 3500)
    return () => clearTimeout(t)
  }, [notice])

  const takeSnapshot = useCallback(
    (reason: SnapshotReason) => {
      if (!camera || !videoRef.current) return
      if (reason === 'event') {
        if (Date.now() - lastEventShot.current < 20_000) return
        lastEventShot.current = Date.now()
      }
      const image = grabFrame(videoRef.current)
      if (image) snapshotRef.current(image, reason)
    },
    [camera]
  )

  // Full screen: log every exit; log the lockdown once it is on.
  const wasFullscreen = useRef(false)
  useEffect(() => {
    const sync = () => {
      const on = isFullscreen()
      if (wasFullscreen.current && !on) {
        recordRef.current({ type: 'fullscreen-exit' })
        takeSnapshot('event')
      }
      wasFullscreen.current = on
      setFullscreen(on)
      if (on && !lockdownLogged.current) {
        lockdownLogged.current = true
        recordRef.current({
          type: 'lockdown',
          fullscreen: true,
          camera: camera && isLive(stream),
          extended: hasExtraScreen() === true,
        })
      }
    }
    sync()
    document.addEventListener('fullscreenchange', sync)
    return () => document.removeEventListener('fullscreenchange', sync)
  }, [camera, stream, takeSnapshot])

  // Leaving the window (another app, another tab, a second screen): log how long.
  useEffect(() => {
    let awaySince: number | null = null
    const leave = () => {
      if (awaySince === null) awaySince = Date.now()
    }
    const back = () => {
      if (document.visibilityState !== 'visible' || !document.hasFocus()) return
      if (awaySince === null) return
      recordRef.current({ type: 'away', ms: Date.now() - awaySince })
      awaySince = null
      takeSnapshot('event')
    }
    const onVisibility = () => (document.visibilityState === 'hidden' ? leave() : back())
    window.addEventListener('blur', leave)
    window.addEventListener('focus', back)
    document.addEventListener('visibilitychange', onVisibility)
    return () => {
      window.removeEventListener('blur', leave)
      window.removeEventListener('focus', back)
      document.removeEventListener('visibilitychange', onVisibility)
    }
  }, [takeSnapshot])

  // Clipboard and drag-and-drop.
  useEffect(() => {
    let internalDrag = false
    const onPaste = (e: ClipboardEvent) => {
      if (!isEditableTarget(e.target)) return
      const text = e.clipboardData?.getData('text/plain') ?? ''
      const hasFiles = (e.clipboardData?.files.length ?? 0) > 0
      if (!hasFiles && memory.current.allows(text)) return
      e.preventDefault()
      e.stopImmediatePropagation()
      recordRef.current({ type: 'paste-blocked', chars: text.length })
      flash('Pasting from outside the assessment is blocked. Type it instead.')
    }
    const onCopyCapture = (e: ClipboardEvent) => {
      if (isEditableTarget(e.target)) {
        memory.current.remember(selectedText(document))
        return
      }
      if (!selectedText(document)) return
      e.preventDefault()
      recordRef.current({ type: 'copy-blocked' })
      flash('Copying the task is blocked during the assessment.')
    }
    // After the editor has filled the clipboard, remember exactly what it put there.
    const onCopyBubble = (e: ClipboardEvent) => {
      if (!isEditableTarget(e.target)) return
      const text = e.clipboardData?.getData('text/plain')
      if (text) memory.current.remember(text)
    }
    const onDragStart = () => {
      internalDrag = true
    }
    const onDragEnd = () => {
      internalDrag = false
    }
    const onDrop = (e: DragEvent) => {
      if (internalDrag) return
      e.preventDefault()
      e.stopImmediatePropagation()
      recordRef.current({ type: 'drop-blocked' })
      flash('Dropping files or text from outside is blocked.')
    }
    const onDragOver = (e: DragEvent) => {
      if (!internalDrag) e.preventDefault()
    }
    document.addEventListener('paste', onPaste, true)
    document.addEventListener('copy', onCopyCapture, true)
    document.addEventListener('cut', onCopyCapture, true)
    document.addEventListener('copy', onCopyBubble)
    document.addEventListener('cut', onCopyBubble)
    document.addEventListener('dragstart', onDragStart, true)
    document.addEventListener('dragend', onDragEnd, true)
    document.addEventListener('drop', onDrop, true)
    document.addEventListener('dragover', onDragOver, true)
    return () => {
      document.removeEventListener('paste', onPaste, true)
      document.removeEventListener('copy', onCopyCapture, true)
      document.removeEventListener('cut', onCopyCapture, true)
      document.removeEventListener('copy', onCopyBubble)
      document.removeEventListener('cut', onCopyBubble)
      document.removeEventListener('dragstart', onDragStart, true)
      document.removeEventListener('dragend', onDragEnd, true)
      document.removeEventListener('drop', onDrop, true)
      document.removeEventListener('dragover', onDragOver, true)
    }
  }, [flash])

  // A second screen plugged in mid-attempt.
  const hadExtraScreen = useRef(false)
  useEffect(() => {
    const check = () => {
      const extra = hasExtraScreen() === true
      if (extra && !hadExtraScreen.current) recordRef.current({ type: 'multi-screen' })
      hadExtraScreen.current = extra
      setExtraScreen(extra)
    }
    check()
    const s = window.screen as Screen & EventTarget
    s.addEventListener?.('change', check)
    return () => s.removeEventListener?.('change', check)
  }, [])

  // Camera: watch the track, take a still on a timer.
  useEffect(() => {
    setCameraLive(isLive(stream))
    if (!camera || !stream) return
    if (videoRef.current) videoRef.current.srcObject = stream
    const tracks = stream.getVideoTracks()
    const ended = () => {
      setCameraLive(false)
      recordRef.current({ type: 'camera-off' })
    }
    tracks.forEach((t) => t.addEventListener('ended', ended))
    const first = setTimeout(() => takeSnapshot('interval'), 5_000)
    const timer = setInterval(() => takeSnapshot('interval'), SNAPSHOT_INTERVAL_SECONDS * 1000)
    return () => {
      clearTimeout(first)
      clearInterval(timer)
      tracks.forEach((t) => t.removeEventListener('ended', ended))
    }
  }, [camera, stream, takeSnapshot])

  // Leaving the attempt (submitted, timed out): back out of full screen, camera off.
  const streamRef = useRef(stream)
  streamRef.current = stream
  useEffect(
    () => () => {
      stopStream(streamRef.current)
      if (isFullscreen()) document.exitFullscreen().catch(() => undefined)
    },
    []
  )

  const resume = async () => {
    setError(null)
    if (camera && !isLive(stream)) {
      try {
        onStream(await openCamera())
      } catch {
        setError('The camera didn’t turn on. Allow camera access for this site, then try again.')
        return
      }
    }
    if (!(await enterFullscreen())) {
      setError(
        document.fullscreenEnabled
          ? 'Full screen was blocked. Allow it for this site and try again.'
          : 'This browser can’t go full screen. Continue on a desktop computer.'
      )
    }
  }

  const blocked = !fullscreen || extraScreen || (camera && !cameraLive)
  // While paused, the workspace can't be clicked or typed in (inert isn't a React 18 prop).
  const workRef = useRef<HTMLDivElement>(null)
  useEffect(() => {
    workRef.current?.toggleAttribute('inert', blocked)
  }, [blocked])
  const reason = extraScreen
    ? 'A second screen is connected. Disconnect it to continue.'
    : camera && !cameraLive
      ? 'The camera is off. Turn it back on to continue.'
      : 'You left full screen. Go back to continue.'

  return (
    <>
      <div ref={workRef} aria-hidden={blocked}>
        {children}
      </div>

      {camera && stream && (
        <div className="fixed bottom-4 right-4 z-40 text-center">
          <video
            ref={videoRef}
            autoPlay
            muted
            playsInline
            aria-label="Your camera, recording snapshots"
            className="h-20 w-28 -scale-x-100 rounded-lg bg-black object-cover"
          />
          <p className="mt-1 text-[0.6875rem] text-ink-faint">Camera on</p>
        </div>
      )}

      {notice && (
        <p
          role="status"
          className="fixed bottom-6 left-1/2 z-50 -translate-x-1/2 rounded-lg bg-ink px-4 py-2 text-sm text-ground shadow-lg"
        >
          {notice}
        </p>
      )}

      {blocked && (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="lockdown-paused"
          className="fixed inset-0 z-50 flex items-center justify-center bg-ground/95 p-6"
        >
          <div className="max-w-md text-center">
            <h2 id="lockdown-paused" className="text-xl font-medium">
              Assessment paused
            </h2>
            <p className="mt-3 text-ink-muted">{reason}</p>
            <p className="mt-2 text-sm text-ink-faint">
              The clock keeps running. Your work is saved.
            </p>
            {error && (
              <p role="alert" className="mt-4 text-sm text-critical">
                {error}
              </p>
            )}
            {!extraScreen && (
              <div className="mt-6">
                <Button onClick={resume}>
                  {camera && !cameraLive ? 'Turn camera on and continue' : 'Back to full screen'}
                </Button>
              </div>
            )}
          </div>
        </div>
      )}
    </>
  )
}
