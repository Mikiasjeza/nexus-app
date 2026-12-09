/**
 * @jest-environment node
 */

import { generateKeyPairSync } from 'node:crypto'
import type { ReactNode } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import PublicSkillPage from '@/app/v/[id]/page'

jest.mock('@/components/Layout/AppPageShell', () => ({
  __esModule: true,
  default: ({ children }: { children: ReactNode }) => children,
}))
jest.mock('@/components/Skills/SkillViewBeacon', () => ({ __esModule: true, default: () => null }))
jest.mock('@/lib/skills/public-page', () => ({
  loadPublicSkill: jest.fn(async () => ({
    publicId: '0123456789ab',
    skillName: 'Python',
    level: 'advanced',
    levelLabel: 'Advanced',
    verifiedAt: '2026-12-01T10:00:00.000Z',
    validUntil: '2027-12-01T10:00:00.000Z',
    holder: { name: 'Sample Person', shareableId: 'share123' },
  })),
}))

const ENV = { ...process.env }
afterEach(() => {
  process.env = { ...ENV }
})

const render = async () =>
  renderToStaticMarkup(await PublicSkillPage({ params: Promise.resolve({ id: '0123456789ab' }) }))

describe('/v/{id} "Download Open Badge" button', () => {
  it('is hidden without the issuer key', async () => {
    delete process.env.OB_ISSUER_PRIVATE_KEY
    delete process.env.OB_ISSUER_KEY_ID
    const html = await render()
    expect(html).toContain('Python')
    expect(html).not.toContain('Download Open Badge')
    expect(html).not.toContain('credential.jwt')
  })

  it('links to the signed credential when the key is set', async () => {
    const { privateKey } = generateKeyPairSync('ed25519')
    process.env.OB_ISSUER_PRIVATE_KEY = privateKey
      .export({ type: 'pkcs8', format: 'der' })
      .toString('base64')
    process.env.OB_ISSUER_KEY_ID = 'key-test'
    const html = await render()
    expect(html).toContain('Download Open Badge')
    expect(html).toContain('href="/v/0123456789ab/credential.jwt"')
    expect(html).toContain('href="/v/0123456789ab/credential.json"')
  })
})
