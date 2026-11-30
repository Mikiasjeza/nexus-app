/**
 * Clipboard rules for the browser lockdown: text copied inside the assessment
 * may be pasted back in (people move their own code around); anything else on
 * the clipboard is blocked. The browser can't see where clipboard text came
 * from, so we remember what was copied here and compare.
 */

const MAX_REMEMBERED = 30
const MAX_LENGTH = 200_000

/** Compares clipboard text the way editors do: line endings and outer space ignored. */
export function normalizeClip(text: string): string {
  return text.replace(/\r\n?/g, '\n').trim()
}

export class ClipboardMemory {
  private items: string[] = []

  remember(text: string) {
    const clip = normalizeClip(text)
    if (!clip || clip.length > MAX_LENGTH) return
    this.items = [clip, ...this.items.filter((t) => t !== clip)].slice(0, MAX_REMEMBERED)
  }

  /** True when the text was copied inside the assessment (or is empty). */
  allows(text: string): boolean {
    const clip = normalizeClip(text)
    if (!clip) return true
    return this.items.includes(clip)
  }
}

/** Where typing and pasting are expected: inputs, textareas, rich editors. */
export function isEditableTarget(target: EventTarget | null): boolean {
  if (!target || typeof (target as Element).closest !== 'function') return false
  const el = target as HTMLElement
  if (el.closest('textarea, input, [contenteditable=""], [contenteditable="true"]')) return true
  return Boolean(el.closest('.monaco-editor, .cm-editor'))
}

/** The text a copy or cut would take from the focused field or the page selection. */
export function selectedText(doc: Document): string {
  const el = doc.activeElement as HTMLInputElement | HTMLTextAreaElement | null
  if (el && (el.tagName === 'TEXTAREA' || el.tagName === 'INPUT')) {
    const { selectionStart, selectionEnd, value } = el
    if (typeof selectionStart === 'number' && typeof selectionEnd === 'number') {
      return value.slice(selectionStart, selectionEnd)
    }
  }
  return doc.getSelection()?.toString() ?? ''
}
