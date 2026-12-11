/**
 * @jest-environment node
 */

/**
 * The old Vercel address (nexus-app-smoky.vercel.app) sends visitors to
 * nexusverified.com, except /api/cron: Vercel Cron does not follow redirects,
 * so a redirected cron path would quietly stop the daily jobs.
 *
 * These checks load the real next.config.js (after the Sentry wrapper) and
 * match requests with path-to-regexp, which Next.js and Vercel both use for
 * `source` ({ strict: true }; Next.js matches case-insensitively and Vercel
 * case-sensitively, so both are checked). A host condition must match the
 * whole hostname, without the port. Next.js also never applies redirects to
 * /_next/ paths; that is not modelled here.
 */

import { readFileSync } from 'fs'
import { join } from 'path'

const { pathToRegexp, compile } = require('next/dist/compiled/path-to-regexp')

interface RouteHas {
  type: string
  key?: string
  value?: string
}

interface Redirect {
  source: string
  destination: string
  permanent?: boolean
  statusCode?: number
  has?: RouteHas[]
  missing?: RouteHas[]
}

const OLD_HOST = 'nexus-app-smoky.vercel.app'
const NEW_ORIGIN = 'https://nexusverified.com'

async function loadRedirects(): Promise<Redirect[]> {
  const exported = require('../next.config.js')
  const config =
    typeof exported === 'function'
      ? await exported('phase-production-server', { defaultConfig: {} })
      : exported
  return typeof config.redirects === 'function' ? config.redirects() : []
}

/** The redirect target for a request, or null when no redirect applies. */
function resolveRedirect(
  redirects: Redirect[],
  host: string,
  pathAndQuery: string,
  { sensitive }: { sensitive: boolean }
): string | null {
  const url = new URL(pathAndQuery, 'http://request.invalid')
  const hostname = host.split(':', 1)[0].toLowerCase()
  for (const redirect of redirects) {
    const keys: { name: string | number }[] = []
    const match = pathToRegexp(redirect.source, keys, {
      strict: true,
      sensitive,
      delimiter: '/',
    }).exec(url.pathname)
    if (!match) continue
    if (redirect.missing?.length) throw new Error('untested condition: missing')
    const hostMatches = (redirect.has ?? []).every((condition) => {
      if (condition.type !== 'host') throw new Error(`untested condition: ${condition.type}`)
      return new RegExp(`^${condition.value}$`).test(hostname)
    })
    if (!hostMatches) continue
    const params = Object.fromEntries(keys.map((key, i) => [key.name, match[i + 1]]))
    const destination = new URL(redirect.destination)
    const pathname = compile(destination.pathname, { validate: false })(params)
    return `${destination.origin}${pathname}${url.search}`
  }
  return null
}

const cronPaths: string[] = JSON.parse(
  readFileSync(join(__dirname, '..', 'vercel.json'), 'utf8')
).crons.map((cron: { path: string }) => cron.path)

describe('redirect from the old Vercel address', () => {
  let redirects: Redirect[]

  beforeAll(async () => {
    redirects = await loadRedirects()
  })

  it('is one permanent rule for the old host only, keeping the path', () => {
    expect(redirects).toEqual([
      {
        source: '/:path((?!api/cron(?:/|$)).*)',
        has: [{ type: 'host', value: 'nexus-app-smoky\\.vercel\\.app' }],
        destination: 'https://nexusverified.com/:path',
        permanent: true,
      },
    ])
  })

  describe.each([
    ['Next.js (case-insensitive)', false],
    ['Vercel (case-sensitive)', true],
  ])('matched like %s', (_label, sensitive) => {
    const resolve = (host: string, path: string) =>
      resolveRedirect(redirects, host, path, { sensitive })

    it.each([
      '/',
      '/pricing?utm_source=x&a=1',
      '/v/abc',
      '/api/health',
      '/privacy',
      '/health',
      '/api/cronjob',
      '/api/cron-status',
      '/api/stripe/webhook',
      '/monitoring?o=1&p=2',
      '/auth/verify-email?token=a%2Bb',
    ])('sends %s on the old host to the same path on nexusverified.com', (path) => {
      expect(resolve(OLD_HOST, path)).toBe(`${NEW_ORIGIN}${path}`)
    })

    it('matches the old host whatever its case or port', () => {
      expect(resolve('NEXUS-APP-SMOKY.Vercel.App:443', '/about')).toBe(`${NEW_ORIGIN}/about`)
    })

    it.each([
      ...new Set([
        '/api/cron',
        '/api/cron/',
        '/api/cron/billing-check',
        '/api/cron/jobs-sync',
        '/api/cron/jobs-sync?force=1',
        ...cronPaths,
      ]),
    ])('never redirects %s, on any host', (path) => {
      for (const host of [
        OLD_HOST,
        'nexusverified.com',
        'nexus-abc123-mikiasjezas-projects.vercel.app',
      ]) {
        expect(resolve(host, path)).toBeNull()
      }
    })

    it.each([
      'nexusverified.com',
      'www.nexusverified.com',
      'nexus-abc123-mikiasjezas-projects.vercel.app',
      'nexus-app-git-main-mikiasjezas-projects.vercel.app',
      'localhost:3000',
      '127.0.0.1:3000',
      'nexus-app-smokyxvercel.app',
      'xnexus-app-smoky.vercel.app',
      'nexus-app-smoky.vercel.app.example.com',
    ])('leaves %s alone', (host) => {
      for (const path of ['/', '/pricing?utm_source=x', '/v/abc', '/api/health']) {
        expect(resolve(host, path)).toBeNull()
      }
    })
  })

  it('keeps every Vercel cron path under /api/cron/', () => {
    expect(cronPaths.length).toBeGreaterThan(0)
    for (const path of cronPaths) expect(path.startsWith('/api/cron/')).toBe(true)
  })
})
