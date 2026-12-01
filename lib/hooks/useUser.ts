'use client'

import { useState, useEffect } from 'react'
import type { User } from '@/lib/types'

type UserState = { user: User | null; loading: boolean }

// One session request shared by every component and page on the screen: the
// header, the onboarding check and the page itself used to ask separately.
let cached: { user: User | null; at: number } | null = null
let fetchPromise: Promise<User | null> | null = null
const listeners = new Set<(s: UserState) => void>()

function notify(s: UserState) {
  listeners.forEach((fn) => fn(s))
}

function fetchSession(): Promise<User | null> {
  if (fetchPromise) return fetchPromise
  const request: Promise<User | null> = fetch('/api/auth/session', { credentials: 'include' })
    .then((r) => r.json())
    .then((data: { user: User | null }) => data.user ?? null)
    .catch(() => null)
    .then((user) => {
      cached = { user, at: Date.now() }
      notify({ user, loading: false })
      // Let a later, deliberate refresh fetch again.
      if (fetchPromise === request) fetchPromise = null
      return user
    })
  fetchPromise = request
  return request
}

/**
 * The signed-in user for code outside React (page loaders): the answer the
 * header already has when it is recent, or the request already in flight.
 */
export function loadSessionUser(maxAgeMs = 15_000): Promise<User | null> {
  if (cached && Date.now() - cached.at < maxAgeMs) return Promise.resolve(cached.user)
  return fetchSession()
}

export function useUser(): UserState {
  const [state, setState] = useState<UserState>({
    user: cached?.user ?? null,
    loading: cached === null,
  })

  useEffect(() => {
    const update = (s: UserState) => setState(s)
    listeners.add(update)
    if (cached === null) fetchSession()
    else setState({ user: cached.user, loading: false })
    return () => {
      listeners.delete(update)
    }
  }, [])

  return state
}

/** Call after login/logout to clear the cached session so the next useUser call re-fetches. */
export function invalidateUserCache() {
  cached = null
  fetchPromise = null
}
