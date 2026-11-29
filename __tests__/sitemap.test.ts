/**
 * @jest-environment node
 */

import sitemap from '@/app/sitemap'

jest.mock('@/lib/config/env', () => ({ getAppUrl: () => 'https://nexus.example' }))

const ENV = { ...process.env }
afterEach(() => {
  process.env = { ...ENV }
})

const paths = () => sitemap().map((p) => new URL(p.url).pathname)

describe('sitemap', () => {
  it('lists the public product pages when Nexus is open', () => {
    delete process.env.PRELAUNCH_MODE
    expect(paths()).toEqual(expect.arrayContaining(['/', '/pricing', '/assessments', '/privacy']))
  })

  it('lists only pages visitors can open while pre-launch mode is on', () => {
    process.env.PRELAUNCH_MODE = 'true'
    const list = paths()
    expect(list).toEqual(expect.arrayContaining(['/', '/privacy', '/terms']))
    expect(list).not.toContain('/pricing')
    expect(list).not.toContain('/assessments')
  })
})
