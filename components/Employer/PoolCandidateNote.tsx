'use client'

import React, { useId, useState } from 'react'
import { useToast } from '@/components/UI/ToastProvider'

const NOTE_MAX_LENGTH = 2000

/**
 * The team's private note about one person on a shortlist. Candidates never see
 * it. People who may edit (owners, admins, recruiters) get an inline editor;
 * viewers only read.
 */
export default function PoolCandidateNote({
  poolId,
  candidateId,
  candidateName,
  note,
  canEdit,
  onSaved,
}: {
  poolId: string
  candidateId: string
  candidateName: string
  note: string | null
  canEdit: boolean
  onSaved: (note: string | null) => void
}) {
  const { addToast } = useToast()
  const fieldId = useId()
  const [editing, setEditing] = useState(false)
  const [draft, setDraft] = useState(note ?? '')
  const [saving, setSaving] = useState(false)

  const save = async () => {
    setSaving(true)
    try {
      const res = await fetch(`/api/employer/pools/${poolId}/candidates/${candidateId}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'include',
        body: JSON.stringify({ note: draft.trim() ? draft : null }),
      })
      const data = await res.json().catch(() => ({}))
      if (!res.ok) throw new Error(data.error || 'Failed to save')
      onSaved(data.note ?? null)
      setEditing(false)
      addToast({ type: 'success', title: data.note ? 'Note saved' : 'Note cleared' })
    } catch (err) {
      addToast({
        type: 'error',
        title: 'Could not save the note',
        message: err instanceof Error ? err.message : 'Please try again.',
      })
    } finally {
      setSaving(false)
    }
  }

  if (editing) {
    return (
      <div className="lg:col-span-3">
        <label htmlFor={fieldId} className="label text-ink-faint">
          Team note on {candidateName}
        </label>
        <textarea
          id={fieldId}
          className="metalab-input mt-2 min-h-24 w-full text-sm"
          value={draft}
          maxLength={NOTE_MAX_LENGTH}
          onChange={(e) => setDraft(e.target.value)}
          placeholder="Why they stood out, what to ask next, who spoke to them"
        />
        <div className="mt-2 flex flex-wrap items-center gap-1.5">
          <button
            type="button"
            className="button-base button-primary min-h-9 px-4 text-sm"
            onClick={save}
            disabled={saving}
          >
            {saving ? 'Saving…' : 'Save note'}
          </button>
          <button
            type="button"
            className="pill"
            onClick={() => {
              setDraft(note ?? '')
              setEditing(false)
            }}
            disabled={saving}
          >
            Cancel
          </button>
          <span className="ml-auto text-xs text-ink-faint">
            {draft.length}/{NOTE_MAX_LENGTH} · only your team sees this
          </span>
        </div>
      </div>
    )
  }

  if (!note && !canEdit) return null

  return (
    <div className="flex flex-wrap items-start gap-3 lg:col-span-3">
      {note ? (
        <p className="max-w-3xl whitespace-pre-line text-sm leading-relaxed text-ink-muted">
          <span className="label mr-2 text-ink-faint">Note</span>
          {note}
        </p>
      ) : null}
      {canEdit && (
        <button
          type="button"
          className="pill"
          onClick={() => {
            setDraft(note ?? '')
            setEditing(true)
          }}
        >
          {note ? 'Edit note' : 'Add a note'}
        </button>
      )}
    </div>
  )
}
