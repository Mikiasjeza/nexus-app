'use client'

import { useEffect, useState } from 'react'
import ToggleSwitch from '@/components/UI/ToggleSwitch'
import { useToast } from '@/components/UI/ToastProvider'

/**
 * Optional emails (block 9): the daily summary of new bell notifications, off
 * by default. Saves as soon as it is switched; the "Stop these emails" link in
 * each summary turns the same switch off.
 */
export default function EmailSettings({ disabled = false }: { disabled?: boolean }) {
  const { addToast } = useToast()
  const [summary, setSummary] = useState(false)
  const [loaded, setLoaded] = useState(false)
  const [saving, setSaving] = useState(false)

  useEffect(() => {
    fetch('/api/email/preferences', { credentials: 'include' })
      .then((r) => (r.ok ? r.json() : null))
      .then((data) => {
        if (data) setSummary(Boolean(data.notificationEmails))
        setLoaded(Boolean(data))
      })
      .catch(() => setLoaded(false))
  }, [])

  const change = async (checked: boolean) => {
    setSaving(true)
    setSummary(checked)
    try {
      const res = await fetch('/api/email/preferences', {
        method: 'PUT',
        credentials: 'include',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ notificationEmails: checked }),
      })
      if (!res.ok) throw new Error('Could not save. Please try again.')
      addToast({
        type: 'success',
        title: checked ? 'Daily summary on' : 'Daily summary off',
      })
    } catch (err) {
      setSummary(!checked)
      addToast({
        type: 'error',
        title: 'Could not update',
        message: err instanceof Error ? err.message : 'Please try again.',
      })
    } finally {
      setSaving(false)
    }
  }

  return (
    <ul className="ruled-list border-y border-line">
      <li className="flex items-start justify-between gap-6 py-5">
        <div>
          <p className="font-medium">Daily notification summary</p>
          <p className="mt-1 text-sm leading-relaxed text-ink-muted">
            One email a day listing your new notifications, such as employers viewing your passport
            or your verified-skill pages. Sent only on days with something new. Your notifications
            stay under the bell either way.
          </p>
        </div>
        <ToggleSwitch
          ariaLabel="Daily notification summary"
          checked={summary}
          disabled={disabled || !loaded || saving}
          onChange={change}
        />
      </li>
    </ul>
  )
}
