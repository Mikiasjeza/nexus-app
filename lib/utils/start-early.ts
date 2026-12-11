/**
 * Start a database read now and await it later, so it runs alongside the
 * lookups before it instead of after them.
 *
 * Awaiting the returned promise gives the same answer, or throws the same
 * error, as awaiting the read where it used to be. If the caller returns
 * before awaiting it (a check failed, nothing was found), a failure is
 * ignored instead of surfacing as an unhandled rejection.
 *
 * For reads only: a write must not start before the checks that guard it.
 */
export function startEarly<T>(lookup: PromiseLike<T>): Promise<T> {
  const promise = Promise.resolve(lookup)
  promise.catch(() => {})
  return promise
}
