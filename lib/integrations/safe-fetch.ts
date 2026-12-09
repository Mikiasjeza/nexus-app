/**
 * Fetch a public web page on behalf of a user, safely.
 *
 * Evidence links are typed in by candidates, so every request here is a
 * request to an address an untrusted person chose. To keep it from reaching
 * anything inside our own network:
 * - only https on the standard port, no credentials in the URL, no IP literals;
 * - the connection's own DNS lookup refuses private, loopback, link-local and
 *   reserved addresses, so a hostname can't be pointed inward after a check
 *   (DNS rebinding);
 * - redirects are followed by hand, at most three, each one checked again;
 * - an 8-second time limit and a 1 MB cap on what is read.
 */

import dns from 'node:dns'
import https from 'node:https'
import net from 'node:net'
import zlib from 'node:zlib'
import type { IncomingMessage } from 'node:http'

export const FETCH_TIMEOUT_MS = 8000
export const MAX_FETCH_BYTES = 1024 * 1024
const MAX_REDIRECTS = 3
const USER_AGENT = 'NexusEvidenceReader/1.0 (+https://nexusverified.com)'

const blocked = new net.BlockList()
for (const [address, prefix] of [
  ['0.0.0.0', 8],
  ['10.0.0.0', 8],
  ['100.64.0.0', 10],
  ['127.0.0.0', 8],
  ['169.254.0.0', 16],
  ['172.16.0.0', 12],
  ['192.0.0.0', 24],
  ['192.0.2.0', 24],
  ['192.88.99.0', 24],
  ['192.168.0.0', 16],
  ['198.18.0.0', 15],
  ['198.51.100.0', 24],
  ['203.0.113.0', 24],
  ['224.0.0.0', 4],
  ['240.0.0.0', 4],
] as const) {
  blocked.addSubnet(address, prefix, 'ipv4')
}
for (const [address, prefix] of [
  ['::', 128],
  ['::1', 128],
  ['64:ff9b::', 96],
  ['100::', 64],
  ['2001::', 23],
  ['2001:db8::', 32],
  ['2002::', 16],
  ['fc00::', 7],
  ['fe80::', 10],
  ['ff00::', 8],
] as const) {
  blocked.addSubnet(address, prefix, 'ipv6')
}

/** True for any address a user-supplied URL must never reach. */
export function isBlockedAddress(address: string): boolean {
  const family = net.isIP(address)
  if (family === 0) return true
  if (family === 6) {
    const lower = address.toLowerCase()
    // IPv4-mapped (::ffff:10.0.0.1) and IPv4-compatible forms: judge the IPv4 part.
    const mapped = lower.match(/^::(?:ffff:)?(\d+\.\d+\.\d+\.\d+)$/)
    if (mapped) return isBlockedAddress(mapped[1])
    if (/^::ffff:/.test(lower)) return true
    return blocked.check(address, 'ipv6')
  }
  return blocked.check(address, 'ipv4')
}

/** The URL if it is one we are willing to fetch at all, otherwise null. */
export function parseFetchableUrl(value: string, base?: string): URL | null {
  let url: URL
  try {
    url = base ? new URL(value, base) : new URL(value)
  } catch {
    return null
  }
  if (url.protocol !== 'https:') return null
  if (url.username || url.password) return null
  if (url.port && url.port !== '443') return null
  const host = url.hostname.toLowerCase()
  if (net.isIP(host.replace(/^\[|\]$/g, '')) !== 0) return null
  if (!host.includes('.')) return null
  if (/(^|\.)(localhost|local|internal|intranet|lan|home|corp|localdomain)$/.test(host)) return null
  return url
}

type LookupResult = { address: string; family: number }
type Resolver = (hostname: string) => Promise<LookupResult[]>

const systemResolver: Resolver = (hostname) => dns.promises.lookup(hostname, { all: true })

/**
 * A `lookup` for https.request that refuses blocked addresses. If any address
 * a name resolves to is blocked, the whole name is refused.
 */
export function makeSafeLookup(resolve: Resolver = systemResolver) {
  return (
    hostname: string,
    options: { all?: boolean } | number | undefined,
    callback: (
      err: NodeJS.ErrnoException | null,
      address: string | LookupResult[],
      family?: number
    ) => void
  ) => {
    resolve(hostname)
      .then((addresses) => {
        if (addresses.length === 0 || addresses.some((a) => isBlockedAddress(a.address))) {
          const error: NodeJS.ErrnoException = new Error(`Refused to connect to ${hostname}`)
          error.code = 'EBLOCKED'
          callback(error, '', 0)
          return
        }
        if (typeof options === 'object' && options?.all) callback(null, addresses)
        else callback(null, addresses[0].address, addresses[0].family)
      })
      .catch((error: NodeJS.ErrnoException) => callback(error, '', 0))
  }
}

export type FetchedPage = {
  url: string
  status: number
  contentType: string
  body: string
  truncated: boolean
}

function decode(response: IncomingMessage): NodeJS.ReadableStream {
  switch ((response.headers['content-encoding'] ?? '').toLowerCase()) {
    case 'gzip':
      return response.pipe(zlib.createGunzip())
    case 'deflate':
      return response.pipe(zlib.createInflate())
    case 'br':
      return response.pipe(zlib.createBrotliDecompress())
    default:
      return response
  }
}

type RequestOnce = (
  url: URL,
  accept: string,
  signal: AbortSignal
) => Promise<{
  status: number
  location?: string
  contentType: string
  body: string
  truncated: boolean
}>

const requestOnce: RequestOnce = (url, accept, signal) =>
  new Promise((resolve, reject) => {
    const request = https.get(
      url,
      {
        lookup: makeSafeLookup() as unknown as typeof dns.lookup,
        headers: {
          'user-agent': USER_AGENT,
          accept,
          'accept-encoding': 'gzip, deflate, br',
          'accept-language': 'en',
        },
        signal,
      },
      (response) => {
        const status = response.statusCode ?? 0
        const contentType = String(response.headers['content-type'] ?? '')
        if (status >= 300 && status < 400) {
          response.resume()
          resolve({
            status,
            location: response.headers.location,
            contentType,
            body: '',
            truncated: false,
          })
          return
        }
        const chunks: Buffer[] = []
        let size = 0
        let truncated = false
        response.on('error', reject)
        response.on('aborted', () => reject(new Error('Response aborted')))
        const stream = decode(response)
        const finish = () =>
          resolve({ status, contentType, body: Buffer.concat(chunks).toString('utf8'), truncated })
        stream.on('data', (chunk: Buffer) => {
          if (truncated) return
          const room = MAX_FETCH_BYTES - size
          if (chunk.length >= room) {
            chunks.push(chunk.subarray(0, room))
            size = MAX_FETCH_BYTES
            truncated = true
            request.destroy()
            finish()
            return
          }
          chunks.push(chunk)
          size += chunk.length
        })
        stream.on('end', () => {
          if (!truncated) finish()
        })
        stream.on('error', (error) => {
          if (!truncated) reject(error)
        })
      }
    )
    request.on('error', reject)
    // Settle on the time limit even if a stream stalls or is cut off mid-way.
    signal.addEventListener('abort', () => reject(new Error('Timed out')), { once: true })
  })

/**
 * Fetch a public page. Returns null when the URL isn't allowed, the request
 * fails, times out or ends on a non-2xx status. Never throws.
 */
export async function fetchPublicPage(
  value: string,
  options: { accept?: string; request?: RequestOnce } = {}
): Promise<FetchedPage | null> {
  const accept = options.accept ?? 'text/html,application/xhtml+xml;q=0.9,*/*;q=0.5'
  const send = options.request ?? requestOnce
  const controller = new AbortController()
  const timer = setTimeout(() => controller.abort(), FETCH_TIMEOUT_MS)
  try {
    let url = parseFetchableUrl(value)
    for (let hop = 0; url && hop <= MAX_REDIRECTS; hop += 1) {
      const result = await send(url, accept, controller.signal)
      if (result.status >= 300 && result.status < 400) {
        url = result.location ? parseFetchableUrl(result.location, url.href) : null
        continue
      }
      if (result.status < 200 || result.status >= 300) return null
      return {
        url: url.href,
        status: result.status,
        contentType: result.contentType,
        body: result.body,
        truncated: result.truncated,
      }
    }
    return null
  } catch {
    return null
  } finally {
    clearTimeout(timer)
  }
}
