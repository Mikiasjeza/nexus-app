'use client'

/**
 * "Profiles you own" on the verification page (plan block 7). A person adds a
 * design, data or writing profile, pastes the code we give them into its bio,
 * and asks us to check. Confirmed profiles make the work under them count as
 * theirs when the AI assesses a link.
 */

import { useEffect, useState } from 'react'
import Button from '@/components/UI/Button'
import { useToast } from '@/components/UI/ToastProvider'
import type { VerifiedProfileDto } from '@/lib/verified-profiles'

const PLATFORM_LABELS: Record<string, string> = {
  figma: 'Figma',
  behance: 'Behance',
  dribbble: 'Dribbble',
  kaggle: 'Kaggle',
  medium: 'Medium',
  substack: 'Substack',
  website: 'Website',
}

const formatDate = (value: string) =>
  new Date(value).toLocaleDateString(undefined, { year: 'numeric', month: 'short', day: 'numeric' })

async function readJson(response: Response): Promise<Record<string, unknown>> {
  return (await response.json().catch(() => ({}))) as Record<string, unknown>
}

export default function OwnedProfiles({ canEdit }: { canEdit: boolean }) {
  const { addToast } = useToast()
  const [profiles, setProfiles] = useState<VerifiedProfileDto[]>([])
  const [url, setUrl] = useState('')
  const [busy, setBusy] = useState<string | null>(null)

  useEffect(() => {
    if (!canEdit) return
    let active = true
    fetch('/api/verified-profiles', { credentials: 'same-origin' })
      .then((response) => (response.ok ? readJson(response) : { profiles: [] }))
      .then((data) => {
        if (active) setProfiles((data.profiles as VerifiedProfileDto[]) ?? [])
      })
      .catch(() => undefined)
    return () => {
      active = false
    }
  }, [canEdit])

  const replace = (profile: VerifiedProfileDto) =>
    setProfiles((current) => current.map((p) => (p.id === profile.id ? profile : p)))

  const addProfile = async (event: React.FormEvent) => {
    event.preventDefault()
    if (!url.trim()) return
    setBusy('add')
    try {
      const response = await fetch('/api/verified-profiles', {
        method: 'POST',
        credentials: 'same-origin',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ url: url.trim() }),
      })
      const data = await readJson(response)
      if (!response.ok) {
        addToast({
          type: 'error',
          title: 'Profile not added',
          message: String(data.error ?? 'Try again.'),
        })
        return
      }
      setProfiles((current) => [...current, data.profile as VerifiedProfileDto])
      setUrl('')
    } finally {
      setBusy(null)
    }
  }

  const checkProfile = async (profile: VerifiedProfileDto) => {
    setBusy(profile.id)
    try {
      const response = await fetch(`/api/verified-profiles/${profile.id}/check`, {
        method: 'POST',
        credentials: 'same-origin',
      })
      const data = await readJson(response)
      if (data.profile) replace(data.profile as VerifiedProfileDto)
      addToast({
        type: response.ok && data.result === 'found' ? 'success' : 'info',
        title: response.ok && data.result === 'found' ? 'Profile confirmed' : 'Not confirmed yet',
        message: String(data.message ?? data.error ?? 'Try again.'),
      })
    } finally {
      setBusy(null)
    }
  }

  const removeProfile = async (profile: VerifiedProfileDto) => {
    setBusy(profile.id)
    try {
      const response = await fetch(`/api/verified-profiles/${profile.id}`, {
        method: 'DELETE',
        credentials: 'same-origin',
      })
      if (response.ok) setProfiles((current) => current.filter((p) => p.id !== profile.id))
    } finally {
      setBusy(null)
    }
  }

  return (
    <section aria-labelledby="owned-profiles-heading" className="mt-24">
      <div className="mb-6 flex flex-wrap items-baseline justify-between gap-4">
        <h2 id="owned-profiles-heading" className="text-2xl font-normal">
          Profiles you own
        </h2>
        <p className="max-w-[52ch] text-sm text-ink-faint">
          Design, data and writing links count as your work once you prove the profile they belong
          to is yours.
        </p>
      </div>

      {!canEdit ? (
        <p className="border-t border-line pt-6 text-ink-muted">
          Sign in to add your Figma, Behance, Dribbble, Kaggle, Medium, Substack or website profile.
        </p>
      ) : (
        <>
          {profiles.length > 0 && (
            <ul className="ruled-list border-y border-line">
              {profiles.map((profile) => (
                <li
                  key={profile.id}
                  className="grid gap-3 py-5 md:grid-cols-[minmax(0,8rem)_minmax(0,1fr)_auto] md:items-center md:gap-8"
                >
                  <p className="text-sm text-ink-muted">
                    {PLATFORM_LABELS[profile.platform] ?? profile.platform}
                  </p>
                  <div className="min-w-0">
                    <a
                      href={profile.url}
                      target="_blank"
                      rel="noopener noreferrer nofollow"
                      className="block truncate text-ink underline-offset-4 hover:underline"
                    >
                      {profile.url.replace(/^https:\/\//, '')}
                    </a>
                    {profile.verifiedAt ? (
                      <p className="mt-1 flex items-center gap-2 text-sm text-verified-ink">
                        <span className="h-1.5 w-1.5 rounded-full bg-verified" aria-hidden />
                        Confirmed {formatDate(profile.verifiedAt)}
                      </p>
                    ) : (
                      <p className="mt-1 text-sm text-ink-faint">
                        Add <code className="font-mono text-ink">{profile.token}</code> anywhere in
                        this profile&apos;s bio, save it, then check.
                      </p>
                    )}
                  </div>
                  <div className="flex gap-2">
                    {!profile.verifiedAt && (
                      <Button
                        size="sm"
                        variant="secondary"
                        onClick={() => checkProfile(profile)}
                        isLoading={busy === profile.id}
                        disabled={busy !== null}
                      >
                        Check
                      </Button>
                    )}
                    <Button
                      size="sm"
                      variant="ghost"
                      onClick={() => removeProfile(profile)}
                      disabled={busy !== null}
                      aria-label={`Remove ${profile.url}`}
                    >
                      Remove
                    </Button>
                  </div>
                </li>
              ))}
            </ul>
          )}

          <form onSubmit={addProfile} className="mt-6 flex flex-wrap items-end gap-3">
            <div className="min-w-0 flex-1 basis-72">
              <label htmlFor="owned-profile-url" className="metalab-label">
                Profile link
              </label>
              <input
                id="owned-profile-url"
                type="url"
                inputMode="url"
                value={url}
                onChange={(event) => setUrl(event.target.value)}
                className="metalab-input"
                placeholder="https://dribbble.com/yourname"
              />
            </div>
            <Button
              type="submit"
              isLoading={busy === 'add'}
              disabled={busy !== null || !url.trim()}
            >
              Add profile
            </Button>
          </form>
        </>
      )}
    </section>
  )
}
