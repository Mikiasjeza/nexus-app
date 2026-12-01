/**
 * Start a page's data requests early, then hand each one to the component
 * that needs it. A page calls prefetchJson() as soon as it mounts; the
 * component that renders later calls takeJson() and gets the request that is
 * already in flight instead of starting a new one after its parent loaded.
 *
 * A prefetched answer is used once and only while fresh, so a component that
 * reloads after a change always fetches again.
 */

const FRESH_MS = 10_000

const store = new Map<string, { at: number; promise: Promise<unknown> }>()

async function fetchJson<T>(url: string): Promise<T> {
  const res = await fetch(url, { credentials: 'include' })
  const data = await res.json().catch(() => ({}))
  if (!res.ok) throw new Error((data as { error?: string }).error || 'Something went wrong')
  return data as T
}

/** Starts a GET now, for a component that will ask for it soon. */
export function prefetchJson(url: string): void {
  const hit = store.get(url)
  if (hit && Date.now() - hit.at < FRESH_MS) return
  const promise = fetchJson(url)
  // A failed prefetch is retried by takeJson, never reported twice.
  promise.catch(() => {
    if (store.get(url)?.promise === promise) store.delete(url)
  })
  store.set(url, { at: Date.now(), promise })
}

/** The prefetched answer when there is a fresh one (used once), else a new request. */
export function takeJson<T>(url: string): Promise<T> {
  const hit = store.get(url)
  store.delete(url)
  if (hit && Date.now() - hit.at < FRESH_MS) return hit.promise as Promise<T>
  return fetchJson<T>(url)
}

/** For tests. */
export function clearPrefetch(): void {
  store.clear()
}
