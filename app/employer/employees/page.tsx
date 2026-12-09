'use client'

import React, { useCallback, useEffect, useState } from 'react'
import Link from 'next/link'
import { formatDistanceToNowStrict } from 'date-fns'
import { Mail } from 'lucide-react'
import AppPageShell from '@/components/Layout/AppPageShell'
import PageHeader from '@/components/Layout/PageHeader'
import Button from '@/components/UI/Button'
import Loader from '@/components/UI/Loader'
import { useToast } from '@/components/UI/ToastProvider'

type SuggestedState = { name: string; state: 'verified' | 'added' | 'missing' }

type Employee =
  | { employeeId: string; joinedAt: string; visible: false }
  | {
      employeeId: string
      joinedAt: string
      visible: true
      name: string | null
      shareableId: string
      verifiedSkills: string[]
      skillsAdded: number
      suggested: SuggestedState[]
    }

type InviteRow = {
  id: string
  email: string | null
  suggestedSkills: string[]
  createdAt: string
  expiresAt: string | null
  status: 'pending' | 'accepted' | 'expired'
  employee: Employee | null
}

type SentInvite = { email: string; emailed: boolean; notified: boolean; link?: string }

const STATE_LABEL: Record<SuggestedState['state'], string> = {
  verified: 'verified',
  added: 'added, not verified yet',
  missing: 'not added yet',
}

function Progress({ employee }: { employee: Employee }) {
  if (!employee.visible) {
    return (
      <p className="mt-2 text-sm text-ink-muted">
        Accepted. Their passport is private or hidden from employers, so their skills stay hidden
        until they make it public.
      </p>
    )
  }
  return (
    <div className="mt-2 space-y-2 text-sm">
      <p className="text-ink-muted">
        {employee.verifiedSkills.length} verified of {employee.skillsAdded} public{' '}
        {employee.skillsAdded === 1 ? 'skill' : 'skills'}
        {employee.verifiedSkills.length > 0 && `: ${employee.verifiedSkills.join(', ')}`}
      </p>
      {employee.suggested.length > 0 && (
        <ul className="flex flex-wrap gap-2" aria-label="Suggested skills">
          {employee.suggested.map((s) => (
            <li
              key={s.name}
              className={
                s.state === 'verified'
                  ? 'border border-verified px-2 py-1 text-verified-ink'
                  : 'border border-line px-2 py-1 text-ink-muted'
              }
            >
              {s.name}: {STATE_LABEL[s.state]}
            </li>
          ))}
        </ul>
      )}
      <Link href={`/share/${employee.shareableId}`} className="metalab-link">
        View passport
      </Link>
    </div>
  )
}

export default function EmployerEmployeesPage() {
  const { addToast } = useToast()
  const [rows, setRows] = useState<InviteRow[]>([])
  const [canManage, setCanManage] = useState(false)
  const [emailConfigured, setEmailConfigured] = useState(true)
  const [inviteDays, setInviteDays] = useState(14)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [emails, setEmails] = useState('')
  const [skills, setSkills] = useState('')
  const [message, setMessage] = useState('')
  const [sending, setSending] = useState(false)
  const [links, setLinks] = useState<SentInvite[]>([])

  const load = useCallback(() => {
    fetch('/api/employer/employees', { credentials: 'include' })
      .then(async (r) => {
        const data = await r.json().catch(() => ({}))
        if (!r.ok) throw new Error(data.error || 'Could not load your employees.')
        setRows(data.invites ?? [])
        setCanManage(Boolean(data.canManage))
        setEmailConfigured(Boolean(data.emailConfigured))
        if (data.inviteDays) setInviteDays(data.inviteDays)
      })
      .catch((e) => setError(e instanceof Error ? e.message : 'Could not load your employees.'))
      .finally(() => setLoading(false))
  }, [])

  useEffect(() => {
    load()
  }, [load])

  const send = async (e: React.FormEvent) => {
    e.preventDefault()
    if (!emails.trim()) return
    setSending(true)
    try {
      const res = await fetch('/api/employer/employees', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'include',
        body: JSON.stringify({ emails, skills, message: message.trim() || undefined }),
      })
      const data = await res.json().catch(() => ({}))
      if (!res.ok) throw new Error(data.error || 'Could not send the invites.')
      const sent: SentInvite[] = data.sent ?? []
      setLinks(sent.filter((s) => s.link))
      setEmails('')
      const skipped: string[] = data.alreadyJoined ?? []
      addToast({
        type: 'success',
        title: sent.length === 1 ? 'Invite ready' : `${sent.length} invites ready`,
        message: skipped.length
          ? `Already accepted: ${skipped.join(', ')}`
          : sent.some((s) => s.emailed)
            ? 'We emailed them.'
            : undefined,
      })
      load()
    } catch (err) {
      addToast({
        type: 'error',
        title: 'Could not invite',
        message: err instanceof Error ? err.message : 'Please try again.',
      })
    } finally {
      setSending(false)
    }
  }

  const remove = async (row: InviteRow) => {
    try {
      const res = await fetch(`/api/employer/employees/${encodeURIComponent(row.id)}`, {
        method: 'DELETE',
        credentials: 'include',
      })
      const data = await res.json().catch(() => ({}))
      if (!res.ok) throw new Error(data.error || 'Could not update.')
      addToast({
        type: 'success',
        title: data.removed === 'invite' ? 'Invite cancelled' : 'Stopped following',
      })
      load()
    } catch (err) {
      addToast({
        type: 'error',
        title: 'Could not update',
        message: err instanceof Error ? err.message : 'Please try again.',
      })
    }
  }

  const accepted = rows.filter((r) => r.status === 'accepted').length
  const pending = rows.filter((r) => r.status === 'pending').length

  return (
    <AppPageShell>
      <div className="page-shell">
        <PageHeader
          title="Employees"
          rule
          description="Invite the people who already work with you to verify their skills. Accepting lets your company see their verified skills. It doesn't add them to your hiring team or use a seat."
        />

        {canManage && (
          <form onSubmit={send} className="border-t border-line pt-6">
            <div className="max-w-[44rem] space-y-5">
              <div>
                <label htmlFor="employee-emails" className="metalab-label">
                  Work email addresses, separated by commas or new lines
                </label>
                <textarea
                  id="employee-emails"
                  rows={3}
                  required
                  placeholder="name@yourcompany.com"
                  value={emails}
                  onChange={(e) => setEmails(e.target.value)}
                  className="metalab-input resize-none"
                />
              </div>
              <div>
                <label htmlFor="employee-skills" className="metalab-label">
                  Skills you&apos;d like verified (optional), separated by commas
                </label>
                <input
                  id="employee-skills"
                  type="text"
                  placeholder="TypeScript, customer research, SQL"
                  value={skills}
                  onChange={(e) => setSkills(e.target.value)}
                  className="metalab-input"
                />
              </div>
              <div>
                <label htmlFor="employee-message" className="metalab-label">
                  A note with the invite (optional)
                </label>
                <textarea
                  id="employee-message"
                  rows={2}
                  maxLength={500}
                  value={message}
                  onChange={(e) => setMessage(e.target.value)}
                  className="metalab-input resize-none"
                />
              </div>
              <p className="text-sm text-ink-faint">
                {emailConfigured
                  ? `We email each person a link that works for ${inviteDays} days.`
                  : `Email isn't set up yet, so you'll get a link for each person to send them yourself. Links work for ${inviteDays} days.`}{' '}
                People who already have a Nexus account also see it under the bell.
              </p>
              <Button
                type="submit"
                disabled={sending || !emails.trim()}
                isLoading={sending}
                leftIcon={<Mail className="size-4" aria-hidden />}
              >
                Invite
              </Button>
            </div>
          </form>
        )}

        {links.length > 0 && (
          <section className="mt-6 border border-line p-4" aria-labelledby="links-heading">
            <h2 id="links-heading" className="label">
              Links to send yourself
            </h2>
            <p className="mt-2 text-sm text-ink-muted">
              Each link works only for the address it was made for. They aren&apos;t shown again.
            </p>
            <ul className="mt-3 space-y-3 text-sm">
              {links.map((l) => (
                <li key={l.email}>
                  <span className="block text-ink">{l.email}</span>
                  <input
                    readOnly
                    value={l.link}
                    aria-label={`Invite link for ${l.email}`}
                    className="metalab-input mt-1 font-mono text-xs"
                    onFocus={(e) => e.currentTarget.select()}
                  />
                </li>
              ))}
            </ul>
          </section>
        )}

        <section className="mt-10" aria-labelledby="employees-heading">
          <div className="flex items-baseline justify-between gap-4 border-t border-rule pt-3">
            <h2 id="employees-heading" className="label">
              Invited
            </h2>
            {!loading && !error && (
              <p className="text-sm text-ink-faint">
                {accepted} accepted · {pending} waiting
              </p>
            )}
          </div>

          {loading ? (
            <Loader />
          ) : error ? (
            <p className="mt-4 border-y border-line py-4 text-sm text-ink-muted" role="alert">
              {error}
            </p>
          ) : rows.length === 0 ? (
            <p className="mt-4 border-y border-line py-4 text-sm text-ink-muted">
              No one invited yet.
              {canManage ? ' Add their work emails above.' : ' Owners and admins can invite.'}
            </p>
          ) : (
            <ul className="ruled-list mt-4 border-y border-line">
              {rows.map((row) => (
                <li key={row.id} className="flex items-start justify-between gap-6 py-5">
                  <div className="min-w-0 flex-1">
                    <p className="font-medium">
                      {row.employee?.visible && row.employee.name
                        ? row.employee.name
                        : (row.email ?? 'Employee')}
                      {row.employee?.visible && row.employee.name && row.email && (
                        <span className="ml-2 text-sm font-normal text-ink-faint">{row.email}</span>
                      )}
                    </p>
                    <p className="mt-1 text-sm text-ink-faint">
                      {row.status === 'accepted'
                        ? `Accepted ${formatDistanceToNowStrict(new Date(row.employee?.joinedAt ?? row.createdAt), { addSuffix: true })}`
                        : row.status === 'pending'
                          ? `Invited ${formatDistanceToNowStrict(new Date(row.createdAt), { addSuffix: true })}, waiting for an answer`
                          : 'Expired or cancelled'}
                    </p>
                    {row.status !== 'accepted' && row.suggestedSkills.length > 0 && (
                      <p className="mt-1 text-sm text-ink-muted">
                        Suggested: {row.suggestedSkills.join(', ')}
                      </p>
                    )}
                    {row.employee && <Progress employee={row.employee} />}
                  </div>
                  {canManage && row.status !== 'expired' && (
                    <Button variant="secondary" size="sm" onClick={() => remove(row)}>
                      {row.status === 'pending' ? 'Cancel invite' : 'Stop following'}
                    </Button>
                  )}
                </li>
              ))}
            </ul>
          )}
        </section>
      </div>
    </AppPageShell>
  )
}
