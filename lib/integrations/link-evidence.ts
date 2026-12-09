/**
 * Evidence beyond code (plan block 7): turn a link to design, data or writing
 * work into something the AI can assess, the way GitHub repositories already
 * are. Reads public metadata only:
 * - Figma files through Figma's oEmbed endpoint (title and author);
 * - Behance, Dribbble, Kaggle, Medium, Substack and other public sites
 *   through their page's Open Graph tags, title and (for writing) the text.
 *
 * Ownership proof: a person adds a profile on one of these platforms, pastes
 * a short "nexus:<code>" into that profile's bio, and Nexus reads it back.
 * The result is passed to the AI as a platform-checked fact, separate from
 * the page's own text (which its author wrote, so it is untrusted).
 */

import { randomBytes } from 'node:crypto'
import { fetchPublicPage, parseFetchableUrl, type FetchedPage } from './safe-fetch'

export const LINK_PLATFORMS = [
  'figma',
  'behance',
  'dribbble',
  'kaggle',
  'medium',
  'substack',
  'website',
] as const
export type LinkPlatform = (typeof LINK_PLATFORMS)[number]

export const PLATFORM_NAMES: Record<LinkPlatform, string> = {
  figma: 'Figma',
  behance: 'Behance',
  dribbble: 'Dribbble',
  kaggle: 'Kaggle',
  medium: 'Medium',
  substack: 'Substack',
  website: 'Website',
}

const TEXT_CHARS = { writing: 6000, other: 1500 }

const bare = (host: string) => host.toLowerCase().replace(/^www\./, '')

/** Hosts handled elsewhere or never worth reading as a page. */
function isExcludedHost(host: string): boolean {
  const h = bare(host)
  return h === 'github.com' || h.endsWith('.github.com')
}

/**
 * Which platform a link belongs to, or null if it isn't a link we read
 * (not https, a private address, or a GitHub link, which has its own reader).
 */
export function detectPlatform(value: string): LinkPlatform | null {
  const url = parseFetchableUrl(value)
  if (!url || isExcludedHost(url.hostname)) return null
  const host = bare(url.hostname)
  if (host === 'figma.com') return 'figma'
  if (host === 'behance.net') return 'behance'
  if (host === 'dribbble.com') return 'dribbble'
  if (host === 'kaggle.com') return 'kaggle'
  if (host === 'medium.com' || host.endsWith('.medium.com')) return 'medium'
  if (host.endsWith('.substack.com')) return 'substack'
  return 'website'
}

const RESERVED_SEGMENTS: Partial<Record<LinkPlatform, string[]>> = {
  behance: ['gallery', 'search', 'joblist', 'hire', 'galleries', 'assets', 'live', 'blog'],
  dribbble: ['shots', 'search', 'jobs', 'tags', 'designers', 'stories', 'session', 'signup'],
  kaggle: ['competitions', 'learn', 'discussions', 'search', 'docs', 'account', 'settings'],
  medium: ['m', 'tag', 'search', 'me', 'plans', 'membership', 'topics'],
}
// Kaggle work lives under /code/<user>/..., /datasets/<user>/..., /models/<user>/...
const KAGGLE_OWNED = ['code', 'datasets', 'models']

/**
 * The account a URL belongs to on its platform ("dribbble:jane"), or null if
 * the URL alone doesn't say. A profile URL and the work under it share a key.
 */
export function profileKey(value: string): string | null {
  const platform = detectPlatform(value)
  if (!platform) return null
  const url = new URL(value)
  const host = bare(url.hostname)
  let segments: string[]
  try {
    segments = url.pathname.split('/').filter(Boolean).map(decodeURIComponent)
  } catch {
    return null
  }
  const first = segments[0]?.toLowerCase()
  const handle = (s: string | undefined) =>
    s && /^@?[a-z0-9][a-z0-9._-]{0,63}$/i.test(s) ? s.toLowerCase() : null

  switch (platform) {
    case 'figma': {
      const h = first?.startsWith('@') ? handle(first) : null
      return h ? `figma:${h}` : null
    }
    case 'kaggle': {
      if (first && KAGGLE_OWNED.includes(first)) {
        const h = handle(segments[1])
        return h ? `kaggle:${h}` : null
      }
      if (!first || RESERVED_SEGMENTS.kaggle!.includes(first)) return null
      const h = handle(first)
      return h ? `kaggle:${h}` : null
    }
    case 'medium': {
      if (host !== 'medium.com') return `medium:${host.replace(/\.medium\.com$/, '')}`
      if (!first || RESERVED_SEGMENTS.medium!.includes(first)) return null
      const h = handle(first)
      return h ? `medium:${h.replace(/^@/, '')}` : null
    }
    case 'substack':
      return `substack:${host.replace(/\.substack\.com$/, '')}`
    case 'website':
      return `website:${host}`
    default: {
      if (!first || RESERVED_SEGMENTS[platform]?.includes(first)) return null
      const h = handle(first)
      return h ? `${platform}:${h}` : null
    }
  }
}

/** A clean profile URL (https, no query or fragment), or null if it isn't a profile we support. */
export function normalizeProfileUrl(value: string): string | null {
  const trimmed = value.trim()
  const withScheme = /^https?:\/\//i.test(trimmed) ? trimmed : `https://${trimmed}`
  const url = parseFetchableUrl(withScheme.replace(/^http:\/\//i, 'https://'))
  if (!url || !profileKey(url.href)) return null
  const path = url.pathname.replace(/\/+$/, '')
  return `https://${url.hostname.toLowerCase()}${path}`
}

/** A new code for someone to paste into a profile bio, e.g. "nexus:3f9a1c2b". */
export function newOwnershipCode(): string {
  return randomBytes(4).toString('hex')
}

export const ownershipToken = (code: string) => `nexus:${code}`

/** True when the page contains the person's exact code (also inside escaped HTML or JSON). */
export function pageHasCode(body: string, code: string): boolean {
  if (!/^[a-f0-9]{8}$/.test(code)) return false
  const text = decodeEntities(body).replace(/\\u003a/gi, ':')
  return new RegExp(`nexus\\s*:\\s*${code}(?![a-f0-9])`, 'i').test(text)
}

/** Read a profile page and say whether the person's code is on it. */
export async function checkProfileOwnership(
  profileUrl: string,
  code: string,
  fetchPage: typeof fetchPublicPage = fetchPublicPage
): Promise<'found' | 'missing' | 'unreachable'> {
  const page = await fetchPage(profileUrl)
  if (!page) return 'unreachable'
  return pageHasCode(page.body, code) ? 'found' : 'missing'
}

// ---------------------------------------------------------------- HTML reading

const ENTITIES: Record<string, string> = {
  amp: '&',
  lt: '<',
  gt: '>',
  quot: '"',
  apos: "'",
  nbsp: ' ',
  '#39': "'",
}

export function decodeEntities(text: string): string {
  return text.replace(/&(#x[0-9a-f]+|#\d+|[a-z0-9]+);/gi, (match, entity: string) => {
    const lower = entity.toLowerCase()
    if (lower.startsWith('#x')) {
      const code = parseInt(lower.slice(2), 16)
      return Number.isFinite(code) && code <= 0x10ffff ? String.fromCodePoint(code) : match
    }
    if (lower.startsWith('#')) {
      const code = parseInt(lower.slice(1), 10)
      return Number.isFinite(code) && code <= 0x10ffff ? String.fromCodePoint(code) : match
    }
    return ENTITIES[lower] ?? match
  })
}

const clean = (text: string) => decodeEntities(text).replace(/\s+/g, ' ').trim()

/** Meta tags by property or name, lower-cased keys (first value wins). */
export function readMetaTags(html: string): Record<string, string> {
  const tags: Record<string, string> = {}
  for (const [tag] of html.matchAll(/<meta\b[^>]*>/gi)) {
    const attrs: Record<string, string> = {}
    for (const m of tag.matchAll(/([a-z:-]+)\s*=\s*("([^"]*)"|'([^']*)')/gi)) {
      attrs[m[1].toLowerCase()] = m[3] ?? m[4] ?? ''
    }
    const key = (attrs.property ?? attrs.name ?? '').toLowerCase()
    if (key && attrs.content !== undefined && !(key in tags)) tags[key] = clean(attrs.content)
  }
  return tags
}

/** The readable text of a page: the article if it has one, otherwise the main or body. */
export function readPageText(html: string): string {
  const withoutNoise = html
    .replace(/<!--[\s\S]*?-->/g, ' ')
    .replace(
      /<(script|style|noscript|svg|template|iframe|nav|footer|header|form)\b[\s\S]*?<\/\1>/gi,
      ' '
    )
  const pick = (tag: string) =>
    withoutNoise.match(new RegExp(`<${tag}\\b[^>]*>([\\s\\S]*?)</${tag}>`, 'i'))?.[1]
  const region = pick('article') ?? pick('main') ?? pick('body') ?? withoutNoise
  return clean(
    region.replace(/<(br|\/p|\/h[1-6]|\/li|\/div)\b[^>]*>/gi, '\n').replace(/<[^>]+>/g, ' ')
  )
}

export function readTitle(html: string): string {
  return clean(html.match(/<title\b[^>]*>([\s\S]*?)<\/title>/i)?.[1] ?? '')
}

// ---------------------------------------------------------------- evidence

export type OwnedProfile = { platform: string; url: string; verifiedAt: Date | null }

export type LinkEvidence = {
  /** Platform-checked ownership. Never contains text from the page or the person. */
  ownership: string
  /** What the page says. Written by whoever owns the page: untrusted. */
  details: string
}

const formatDate = (date: Date) => date.toISOString().slice(0, 10)

/** The ownership fact for a link, from the person's confirmed profiles only. */
/**
 * True when a confirmed profile covers this link. On the named platforms the
 * account must match. For other websites the link must be on the same host
 * and under the profile's path: a code on a site's home page covers the whole
 * site, but a code on one page of a shared host (a paste site, a document
 * host) covers only that page and what sits under it.
 */
export function profileCovers(profileUrl: string, url: string): boolean {
  const platform = detectPlatform(url)
  if (!platform || detectPlatform(profileUrl) !== platform) return false
  if (platform !== 'website') {
    const key = profileKey(url)
    return key !== null && key === profileKey(profileUrl)
  }
  const a = new URL(profileUrl)
  const b = new URL(url)
  if (bare(a.hostname) !== bare(b.hostname)) return false
  const base = a.pathname.replace(/\/+$/, '').toLowerCase()
  const path = b.pathname.replace(/\/+$/, '').toLowerCase()
  return base === '' || path === base || path.startsWith(`${base}/`)
}

/** The ownership fact for a link, from the person's confirmed profiles only. */
export function describeOwnership(url: string, profiles: OwnedProfile[]): string {
  const platform = detectPlatform(url)
  if (!platform) return 'Ownership: unknown.'
  const name = PLATFORM_NAMES[platform]
  const confirmed = profiles.filter((p) => p.verifiedAt && detectPlatform(p.url) === platform)
  const match = confirmed.find((p) => profileCovers(p.url, url))
  if (match) {
    return `Ownership: confirmed. The submitter proved they control the ${name} account or page this link belongs to (${match.url}) by adding a Nexus code to it, checked ${formatDate(match.verifiedAt!)}.`
  }
  if (confirmed.length > 0) {
    return `Ownership: unconfirmed for this page. The submitter controls the ${name} profile ${confirmed[0].url}, but this page could not be tied to that profile.`
  }
  return `Ownership: unconfirmed. The submitter has not proved they control this ${name} account, so there is no proof this is their work.`
}

type Section = string | null | undefined | false

function summarizePage(page: FetchedPage, platform: LinkPlatform): string {
  const isHtml = /html|xml/i.test(page.contentType) || /^\s*</.test(page.body)
  if (!isHtml) {
    return `The link is a ${page.contentType || 'non-HTML'} file, not a page that could be read.`
  }
  const meta = readMetaTags(page.body)
  const title = meta['og:title'] || readTitle(page.body)
  const author = meta.author || meta['article:author'] || meta['twitter:creator'] || ''
  const isWriting = platform === 'medium' || platform === 'substack' || platform === 'website'
  const limit = isWriting ? TEXT_CHARS.writing : TEXT_CHARS.other
  const text = readPageText(page.body)
  const published = meta['article:published_time'] || meta['og:updated_time'] || ''
  const sections: Section[] = [
    `${PLATFORM_NAMES[platform]} page ${page.url}`,
    title && `Title: ${title}`,
    meta['og:site_name'] && `Site: ${meta['og:site_name']}`,
    author && `Author (as the page states it): ${author}`,
    published && `Published: ${published.slice(0, 10)}`,
    meta['og:description'] && `Description: ${meta['og:description']}`,
    text &&
      `${isWriting ? 'Text' : 'Page text'} (start${text.length > limit ? `, first ${limit} characters` : ''}):\n${text.slice(0, limit)}`,
  ]
  return sections.filter(Boolean).join('\n\n')
}

const FIGMA_FILE = /^\/(file|design|proto|board|slides)\//

async function describeFigma(
  url: string,
  fetchPage: typeof fetchPublicPage
): Promise<string | null> {
  if (!FIGMA_FILE.test(new URL(url).pathname)) return null
  const oembed = await fetchPage(
    `https://www.figma.com/api/oembed?url=${encodeURIComponent(url)}`,
    { accept: 'application/json' }
  )
  if (!oembed) return `Figma file ${url} could not be read (it may be private).`
  try {
    const data = JSON.parse(oembed.body) as Record<string, unknown>
    const text = (key: string) => (typeof data[key] === 'string' ? clean(data[key] as string) : '')
    return [
      `Figma file ${url}`,
      text('title') && `Title: ${text('title')}`,
      text('author_name') && `Author (as Figma states it): ${text('author_name')}`,
    ]
      .filter(Boolean)
      .join('\n\n')
  } catch {
    return `Figma file ${url} could not be read.`
  }
}

/**
 * What a design, data or writing link shows and whether the submitter owns
 * it, or null for links this reader doesn't handle. Never throws.
 */
export async function describeLink(
  url: string,
  profiles: OwnedProfile[],
  fetchPage: typeof fetchPublicPage = fetchPublicPage
): Promise<LinkEvidence | null> {
  const platform = detectPlatform(url)
  if (!platform) return null
  const ownership = describeOwnership(url, profiles)
  try {
    if (platform === 'figma') {
      const figma = await describeFigma(url, fetchPage)
      if (figma) return { ownership, details: figma }
    }
    const page = await fetchPage(url)
    if (!page) {
      return {
        ownership,
        details: `${PLATFORM_NAMES[platform]} link ${url} could not be read (it may be private, missing or slow).`,
      }
    }
    return { ownership, details: summarizePage(page, platform) }
  } catch {
    return { ownership, details: `${PLATFORM_NAMES[platform]} link ${url} could not be read.` }
  }
}
