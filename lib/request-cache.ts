/**
 * Share one lookup between the parts of a single server render, such as a
 * page and its generateMetadata, which Next.js runs for the same request.
 *
 * This is React's cache(): an answer is kept for one request only and is
 * never shared between visitors or requests. Outside a server render (route
 * handlers, jest) each call simply runs the lookup again.
 */

import * as React from 'react'

type Cache = <A extends unknown[], R>(fn: (...args: A) => R) => (...args: A) => R

// The app router runs on the React that ships inside Next.js, which has
// cache(). The React in node_modules (jest, and the types) is older and has not.
const reactCache = (React as unknown as { cache?: Cache }).cache

export function perRequest<A extends unknown[], R>(fn: (...args: A) => R): (...args: A) => R {
  return reactCache ? reactCache(fn) : fn
}
