'use client'

import { Suspense, useEffect, useState } from 'react'
import Link from 'next/link'
import { useRouter, useSearchParams } from 'next/navigation'
import AuthShell from '@/components/Layout/AuthShell'
import Button from '@/components/UI/Button'
import Loader from '@/components/UI/Loader'
import { invalidateUserCache, useUser } from '@/lib/hooks/useUser'

type InviteInfo = {
  companyName: string
  suggestedSkills: string[]
  message: string | null
  expiresAt: string
  status: 'pending' | 'accepted' | 'expired'
}

const titleClass = 'mb-3 font-display text-[2.5rem] font-medium leading-tight'

function EmployeeInvite() {
  const router = useRouter()
  const params = useSearchParams()
  const token = params.get('token') ?? ''
  const inviteId = params.get('invite') ?? ''
  const { user, loading } = useUser()
  const [info, setInfo] = useState<InviteInfo | null>(null)
  const [lookupError, setLookupError] = useState('')
  const [looking, setLooking] = useState(true)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [wrongAccount, setWrongAccount] = useState(false)
  const [done, setDone] = useState(false)

  const query = token
    ? `token=${encodeURIComponent(token)}`
    : `invite=${encodeURIComponent(inviteId)}`
  const here = `/employee-invite?${query}`

  useEffect(() => {
    if (!token && !inviteId) {
      setLooking(false)
      return
    }
    // An invite id only resolves for the signed-in invited address, so wait for the session.
    if (!token && loading) return
    fetch(`/api/employee-invite?${query}`, { credentials: 'include' })
      .then(async (r) => {
        const data = await r.json().catch(() => ({}))
        if (!r.ok) throw new Error(data.error || 'This invite link is not valid.')
        setInfo(data)
      })
      .catch((e) =>
        setLookupError(e instanceof Error ? e.message : 'This invite link is not valid.')
      )
      .finally(() => setLooking(false))
  }, [token, inviteId, query, loading])

  const accept = async () => {
    setBusy(true)
    setError('')
    try {
      const res = await fetch('/api/employee-invite', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'include',
        body: JSON.stringify(token ? { token } : { inviteId }),
      })
      const data = await res.json().catch(() => ({}))
      if (!res.ok) {
        setWrongAccount(Boolean(data.wrongAccount))
        throw new Error(data.error || 'Could not accept the invite')
      }
      setDone(true)
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not accept the invite')
    } finally {
      setBusy(false)
    }
  }

  if (!token && !inviteId) {
    return <p className="text-base metalab-muted">This invite link is missing its code.</p>
  }

  // Signed out with only an invite id: sign in first, then we can look it up.
  if (!token && !loading && !user) {
    return <SignInChoices here={here} intro="Sign in to see your invite." />
  }

  if (looking || (loading && !info)) return <Loader />

  if (lookupError || !info) {
    return (
      <>
        <h1 className={titleClass}>Invite not found</h1>
        <p className="text-base metalab-muted">
          {lookupError || 'This invite link is not valid.'} Ask whoever invited you for a new link.
        </p>
      </>
    )
  }

  const company = info.companyName

  if (done) {
    return (
      <>
        <h1 className={titleClass}>You&apos;re connected to {company}</h1>
        <p className="mb-8 text-base metalab-muted">
          {company} can now see the skills you verify, while your passport is public and visible to
          employers. You can stop sharing any time in Settings.
        </p>
        <div className="flex flex-col gap-3">
          <Link href="/verification" className="button-base button-primary min-h-11 px-5">
            Verify a skill
          </Link>
          <Link href="/settings" className="button-base button-secondary min-h-11 px-5">
            Check your passport settings
          </Link>
        </div>
      </>
    )
  }

  const details = (
    <>
      <p className="mb-6 text-base metalab-muted">
        {company} invited you to verify your skills on Nexus. If you accept, {company} can see your
        verified skills while your passport is public and visible to employers. You won&apos;t join
        their hiring team, and they see nothing else in your account.
      </p>
      {info.suggestedSkills.length > 0 && (
        <p className="mb-6 text-base">
          <span className="metalab-muted">Skills they suggest: </span>
          {info.suggestedSkills.join(', ')}
        </p>
      )}
      {info.message && (
        <blockquote className="mb-6 whitespace-pre-line border-l border-rule pl-4 text-base metalab-muted">
          {info.message}
        </blockquote>
      )}
    </>
  )

  if (info.status !== 'pending') {
    return (
      <>
        <h1 className={titleClass}>Verify your skills with {company}</h1>
        <p className="text-base metalab-muted">
          {info.status === 'accepted'
            ? 'This invite has already been accepted.'
            : 'This invite has expired or was cancelled. Ask for a new one.'}
        </p>
      </>
    )
  }

  if (!loading && !user) {
    return (
      <>
        <h1 className={titleClass}>Verify your skills with {company}</h1>
        {details}
        <SignInChoices
          here={here}
          intro="Sign in, or create an account with the email address the invite was sent to."
        />
      </>
    )
  }

  return (
    <>
      <h1 className={titleClass}>Verify your skills with {company}</h1>
      {details}
      {user && <p className="mb-6 text-sm metalab-muted">You&apos;re signed in as {user.email}.</p>}
      {error && (
        <div className="metalab-alert-error" role="alert">
          <p>{error}</p>
        </div>
      )}
      <Button onClick={accept} isLoading={busy} disabled={busy} fullWidth size="lg">
        Accept and share my verified skills
      </Button>
      {wrongAccount && (
        <p className="mt-6 text-sm metalab-muted">
          <button
            type="button"
            className="metalab-link"
            onClick={async () => {
              await fetch('/api/auth/logout', { method: 'POST', credentials: 'include' })
              invalidateUserCache()
              router.push(`/auth/login?next=${encodeURIComponent(here)}`)
            }}
          >
            Sign out
          </button>{' '}
          and sign in with the invited address, or ask for an invite to {user?.email}.
        </p>
      )}
    </>
  )
}

function SignInChoices({ here, intro }: { here: string; intro: string }) {
  return (
    <>
      <p className="mb-6 text-base metalab-muted">{intro}</p>
      <div className="flex flex-col gap-3">
        <Link
          href={`/auth/login?next=${encodeURIComponent(here)}`}
          className="button-base button-primary min-h-11 px-5"
        >
          Sign in
        </Link>
        <Link
          href={`/auth/register?next=${encodeURIComponent(here)}`}
          className="button-base button-secondary min-h-11 px-5"
        >
          Create an account
        </Link>
      </div>
    </>
  )
}

/** Opened from an employee invite email or bell notification. */
export default function EmployeeInvitePage() {
  return (
    <AuthShell maxWidthClass="max-w-md">
      <Suspense fallback={<Loader />}>
        <EmployeeInvite />
      </Suspense>
    </AuthShell>
  )
}
