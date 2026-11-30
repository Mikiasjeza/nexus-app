/**
 * @jest-environment jsdom
 */

import { act, fireEvent, render, screen } from '@testing-library/react'
import { LockdownGuard, LockdownPrecheck } from '@/components/Assessments/Lockdown'
import { ClipboardMemory, isEditableTarget, normalizeClip } from '@/lib/assessments/clipboard-guard'

let fullscreenElement: Element | null = null
beforeAll(() => {
  Object.defineProperty(document, 'fullscreenElement', {
    configurable: true,
    get: () => fullscreenElement,
  })
  Object.defineProperty(document, 'fullscreenEnabled', { configurable: true, value: true })
  document.exitFullscreen = jest.fn(async () => {
    fullscreenElement = null
  })
  document.documentElement.requestFullscreen = jest.fn(async () => {
    fullscreenElement = document.documentElement
  })
  window.matchMedia = jest.fn().mockReturnValue({ matches: false })
})
beforeEach(() => {
  fullscreenElement = document.documentElement
})

/** A paste event carrying clipboard text, as jsdom lacks ClipboardEvent data. */
function paste(target: Element, text: string) {
  const event = new Event('paste', { bubbles: true, cancelable: true }) as ClipboardEvent
  Object.defineProperty(event, 'clipboardData', {
    value: { getData: () => text, files: { length: 0 } },
  })
  act(() => {
    target.dispatchEvent(event)
  })
  return event
}

function copy(target: Element, text: string) {
  const event = new Event('copy', { bubbles: true, cancelable: true }) as ClipboardEvent
  Object.defineProperty(event, 'clipboardData', {
    value: { getData: () => text, setData: () => undefined },
  })
  act(() => {
    target.dispatchEvent(event)
  })
  return event
}

function renderGuard() {
  const record = jest.fn()
  const pasted = jest.fn()
  render(
    <LockdownGuard
      camera={false}
      stream={null}
      onStream={jest.fn()}
      record={record}
      snapshot={jest.fn()}
    >
      <textarea aria-label="Answer" onPaste={() => pasted()} />
      <p>Task: write a function that sums the list.</p>
    </LockdownGuard>
  )
  return { record, pasted, box: screen.getByLabelText('Answer') }
}

describe('clipboard rules', () => {
  it('only allows pasting text copied inside the assessment', () => {
    const memory = new ClipboardMemory()
    expect(memory.allows('')).toBe(true)
    expect(memory.allows('from the internet')).toBe(false)
    memory.remember('my own code\r\n')
    expect(memory.allows('  my own code\n')).toBe(true)
    expect(normalizeClip('a\r\nb ')).toBe('a\nb')
  })

  it('knows where typing happens', () => {
    const box = document.createElement('textarea')
    const editor = document.createElement('div')
    editor.className = 'cm-editor'
    const line = document.createElement('div')
    editor.appendChild(line)
    expect(isEditableTarget(box)).toBe(true)
    expect(isEditableTarget(line)).toBe(true)
    expect(isEditableTarget(document.createElement('p'))).toBe(false)
  })
})

describe('LockdownGuard', () => {
  it('logs the lockdown once it is full screen', () => {
    const { record } = renderGuard()
    expect(record).toHaveBeenCalledWith(
      expect.objectContaining({ type: 'lockdown', fullscreen: true, camera: false })
    )
  })

  it('blocks a paste from outside and logs it', () => {
    const { record, pasted, box } = renderGuard()
    const outside = 'console.log("copied from a website")'
    const event = paste(box, outside)
    expect(event.defaultPrevented).toBe(true)
    expect(pasted).not.toHaveBeenCalled()
    expect(record).toHaveBeenCalledWith({ type: 'paste-blocked', chars: outside.length })
    expect(screen.getByRole('status').textContent).toMatch(/blocked/)
  })

  it('lets people paste their own text back in', () => {
    const { record, pasted, box } = renderGuard()
    copy(box, 'const total = 0')
    const event = paste(box, 'const total = 0')
    expect(event.defaultPrevented).toBe(false)
    expect(pasted).toHaveBeenCalled()
    expect(record).not.toHaveBeenCalledWith(expect.objectContaining({ type: 'paste-blocked' }))
  })

  it('blocks copying the task text', () => {
    const { record } = renderGuard()
    const task = screen.getByText(/write a function/)
    const range = document.createRange()
    range.selectNodeContents(task)
    window.getSelection()?.removeAllRanges()
    window.getSelection()?.addRange(range)
    const event = copy(task, '')
    expect(event.defaultPrevented).toBe(true)
    expect(record).toHaveBeenCalledWith({ type: 'copy-blocked' })
  })

  it('pauses the work when full screen is left, and logs the exit', () => {
    const { record } = renderGuard()
    expect(screen.queryByRole('dialog')).toBeNull()
    act(() => {
      fullscreenElement = null
      document.dispatchEvent(new Event('fullscreenchange'))
    })
    expect(record).toHaveBeenCalledWith({ type: 'fullscreen-exit' })
    expect(screen.getByRole('dialog').textContent).toMatch(/left full screen/i)
    expect(screen.getByLabelText('Answer').closest('[inert]')).not.toBeNull()
  })

  it('logs how long the window was left', () => {
    const { record } = renderGuard()
    const hasFocus = jest.spyOn(document, 'hasFocus')
    act(() => {
      window.dispatchEvent(new Event('blur'))
    })
    hasFocus.mockReturnValue(true)
    act(() => {
      window.dispatchEvent(new Event('focus'))
    })
    expect(record).toHaveBeenCalledWith(
      expect.objectContaining({ type: 'away', ms: expect.any(Number) })
    )
    hasFocus.mockRestore()
  })
})

describe('LockdownPrecheck', () => {
  it('needs agreement before it starts, then goes full screen and starts', async () => {
    fullscreenElement = null
    const onStart = jest.fn(async () => undefined)
    render(<LockdownPrecheck camera={false} busy={false} onStart={onStart} />)
    const start = screen.getByRole('button', { name: /enter full screen and start/i })
    expect(start).toBeDisabled()
    fireEvent.click(screen.getByRole('checkbox'))
    expect(start).not.toBeDisabled()
    await act(async () => {
      fireEvent.click(start)
    })
    expect(document.documentElement.requestFullscreen).toHaveBeenCalled()
    expect(onStart).toHaveBeenCalledWith(null)
  })

  it('says so when the browser never answers the full-screen request', async () => {
    jest.useFakeTimers()
    fullscreenElement = null
    const hang = jest.fn(() => new Promise<void>(() => undefined))
    const original = document.documentElement.requestFullscreen
    document.documentElement.requestFullscreen = hang
    const onStart = jest.fn(async () => undefined)
    render(<LockdownPrecheck camera={false} busy={false} onStart={onStart} />)
    fireEvent.click(screen.getByRole('checkbox'))
    fireEvent.click(screen.getByRole('button', { name: /enter full screen and start/i }))
    await act(async () => {
      jest.advanceTimersByTime(4000)
    })
    expect(screen.getByRole('alert').textContent).toMatch(/didn’t turn on/)
    expect(onStart).not.toHaveBeenCalled()
    document.documentElement.requestFullscreen = original
    jest.useRealTimers()
  })

  it('refuses phones and tablets', () => {
    ;(window.matchMedia as jest.Mock).mockReturnValueOnce({ matches: true })
    Object.defineProperty(window.screen, 'width', { configurable: true, value: 390 })
    render(<LockdownPrecheck camera={false} busy={false} onStart={jest.fn()} />)
    fireEvent.click(screen.getByRole('checkbox'))
    expect(screen.getByRole('button', { name: /enter full screen and start/i })).toBeDisabled()
    expect(screen.getByText(/phones and tablets/i)).toBeTruthy()
  })
})
