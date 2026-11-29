/**
 * @jest-environment node
 */

import { readdirSync, statSync } from 'fs'
import { join } from 'path'
import { NextRequest } from 'next/server'
import { proxy } from '@/proxy'
import { KNOWN_TOP_SEGMENTS, isKnownPath, notFoundMarkdown } from '@/lib/site-routes'
import { isPrelaunchPublic } from '@/lib/prelaunch'
import { jsonLdScript, siteJsonLd } from '@/lib/structured-data'
import { llmsTxt } from '@/lib/llms-txt'
import { GET as llmsGet } from '@/app/llms.txt/route'

jest.mock('@/lib/config/env', () => ({
  env: { isGuestMode: false },
  getAppUrl: () => 'https://nexus.example',
}))

const ENV = { ...process.env }
afterEach(() => {
  process.env = { ...ENV }
})

const visit = (path: string, accept = 'text/html', cookie = '') =>
  proxy(
    new NextRequest(`https://nexus.example${path}`, {
      headers: { accept, ...(cookie ? { cookie } : {}) },
    })
  )

describe('known paths', () => {
  it('lists every route folder and metadata file in app/', () => {
    const appDir = join(process.cwd(), 'app')
    const routes = readdirSync(appDir)
      .filter((name) => statSync(join(appDir, name)).isDirectory())
      .filter((name) => !name.startsWith('(') && !name.startsWith('_'))
    const metadata = ['apple-icon', 'icon', 'manifest.webmanifest', 'robots.txt', 'sitemap.xml']
    for (const segment of [...routes, ...metadata]) {
      expect(KNOWN_TOP_SEGMENTS.has(segment)).toBe(true)
    }
  })

  it('knows real pages and not made-up ones', () => {
    expect(isKnownPath('/')).toBe(true)
    expect(isKnownPath('/dashboard')).toBe(true)
    expect(isKnownPath('/assessments/python')).toBe(true)
    expect(isKnownPath('/some-path-that-does-not-exist')).toBe(false)
    expect(isKnownPath('/wp-admin')).toBe(false)
  })
})

describe.each([
  ['Nexus open', 'false'],
  ['pre-launch mode', 'true'],
])('unknown paths (%s)', (_label, mode) => {
  beforeEach(() => {
    process.env.PRELAUNCH_MODE = mode
  })

  it('are passed to the 404 page instead of redirecting to login or Coming Soon', () => {
    const res = visit('/some-path-that-does-not-exist')
    expect(res.status).toBe(200) // NextResponse.next(): Next.js then renders not-found with 404
    expect(res.headers.get('location')).toBeNull()
    expect(res.headers.get('x-middleware-next')).toBe('1')
  })

  it('answer agents that ask for Markdown with a 404 and a Markdown explanation', async () => {
    const res = visit('/some-path-that-does-not-exist', 'text/markdown')
    expect(res.status).toBe(404)
    expect(res.headers.get('content-type')).toBe('text/markdown; charset=utf-8')
    expect(res.headers.get('vary')).toBe('Accept')
    const body = await res.text()
    expect(body.length).toBeGreaterThan(20)
    expect(body).toContain('https://nexus.example/sitemap.xml')
    expect(body).toContain('https://nexus.example/llms.txt')
  })

  it('still protect real app pages', () => {
    const res = visit('/dashboard')
    expect(res.status).toBe(307)
  })
})

describe('notFoundMarkdown', () => {
  it('names the path without letting it break the Markdown', () => {
    const md = notFoundMarkdown('/a`b\nc', 'https://nexus.example')
    expect(md).toContain('`/abc`')
    expect(md.startsWith('# 404')).toBe(true)
  })
})

describe('public trust pages', () => {
  it('keeps About, Contact, Privacy and llms.txt open in pre-launch mode', () => {
    for (const path of ['/about', '/contact', '/privacy', '/llms.txt']) {
      expect(isPrelaunchPublic(path)).toBe(true)
    }
  })

  it('serves them to signed-out visitors in both modes', () => {
    for (const mode of ['false', 'true']) {
      process.env.PRELAUNCH_MODE = mode
      for (const path of ['/about', '/contact', '/llms.txt']) {
        expect(visit(path).headers.get('location')).toBeNull()
      }
    }
  })
})

describe('structured data', () => {
  const data = siteJsonLd('https://nexus.example/')
  const types = data['@graph'].map((n) => n['@type'])

  it('describes the organization, website and app', () => {
    expect(data['@context']).toBe('https://schema.org')
    expect(types).toEqual(['Organization', 'WebSite', 'SoftwareApplication'])
    const app = data['@graph'][2] as Record<string, unknown>
    expect(app).toMatchObject({
      name: 'Nexus',
      url: 'https://nexus.example/',
      operatingSystem: 'Web',
      offers: { '@type': 'Offer', price: '0', priceCurrency: 'USD' },
    })
    expect(String(app.keywords)).toContain('skill verification')
  })

  it('is safe to inline in a script tag', () => {
    const html = jsonLdScript({ a: '</script><b>&' })
    expect(html).not.toMatch(/[<>&]/)
    expect(JSON.parse(html)).toEqual({ a: '</script><b>&' })
  })
})

describe('llms.txt', () => {
  it('follows the llms.txt layout and says when to use Nexus', () => {
    const txt = llmsTxt('https://nexus.example', false)
    const lines = txt.split('\n')
    expect(lines[0]).toBe('# Nexus')
    expect(lines[2].startsWith('> ')).toBe(true)
    expect(txt).toContain('## When to use Nexus')
    expect(txt).toContain('- [Pricing](https://nexus.example/pricing)')
    expect(txt).toContain('/verify/')
  })

  it('says Nexus is in pre-launch and lists only open pages while it is', () => {
    const txt = llmsTxt('https://nexus.example', true)
    expect(txt).toContain('pre-launch')
    expect(txt).toContain('(https://nexus.example/about)')
    expect(txt).not.toContain('/pricing')
    expect(txt).not.toContain('/verify/')
  })

  it('is served as text', async () => {
    const res = llmsGet()
    expect(res.headers.get('content-type')).toBe('text/plain; charset=utf-8')
    expect((await res.text()).startsWith('# Nexus')).toBe(true)
  })
})
