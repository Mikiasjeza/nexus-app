/**
 * @jest-environment node
 *
 * Database round trips on the public pages: /v/{id} (verified skills) and
 * /verify/{id} (assessment credentials), whose lookup the credential download
 * (/v/{id}/credential.json and .jwt for an NX- id) shares. Next.js renders a
 * page and its generateMetadata in one request; React's cache() is simulated
 * here as one memo per test, which is what each request gets.
 */

import type { ReactNode } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import PublicSkillPage, { generateMetadata as skillMetadata } from '@/app/v/[id]/page'
import VerifyCredentialPage, {
  generateMetadata as credentialMetadata,
} from '@/app/verify/[id]/page'
import { publicCredential } from '@/lib/assessments/verify'
import { buildCredential } from '@/lib/open-badges/issue'
import { roundTrips } from '@/test-utils/db-round-trips'

const mockMemo = new Map<unknown, Map<string, unknown>>()
jest.mock('react', () => {
  const actual = jest.requireActual('react')
  return {
    ...actual,
    // React's cache() as one Next.js request sees it: one memo for the request.
    cache:
      <A extends unknown[], R>(fn: (...args: A) => R) =>
      (...args: A): R => {
        const memo = mockMemo.get(fn) ?? new Map<string, unknown>()
        mockMemo.set(fn, memo)
        const key = JSON.stringify(args)
        if (!memo.has(key)) memo.set(key, fn(...args))
        return memo.get(key) as R
      },
  }
})

let mockSignedIn = false
jest.mock('next/headers', () => ({
  cookies: async () => ({
    get: (name: string) =>
      name === 'nexus_session' && mockSignedIn ? { value: 'token' } : undefined,
  }),
}))
jest.mock('@/lib/config/env', () => {
  const actual = jest.requireActual('@/lib/config/env')
  return { ...actual, env: { ...actual.env, isGuestMode: false } }
})
jest.mock('@/lib/ai/client', () => ({ aiClient: {} }))
jest.mock('@/components/Layout/AppPageShell', () => ({
  __esModule: true,
  default: ({ children }: { children: ReactNode }) => children,
}))
jest.mock('@/components/Skills/SkillViewBeacon', () => ({ __esModule: true, default: () => null }))
jest.mock('@/lib/storage/upload', () => ({
  storageService: { keyFromUrl: () => null, getPresignedUrl: async () => null },
}))
jest.mock('@/lib/billing/entitlements', () => ({ companyCan: jest.fn() }))
jest.mock('@/lib/db', () => ({
  prisma: {
    skill: { findFirst: jest.fn() },
    session: { findUnique: jest.fn() },
    companyMember: { findFirst: jest.fn() },
    credential: { findUnique: jest.fn() },
    user: { findUnique: jest.fn() },
    attemptEvent: { findMany: jest.fn() },
  },
}))

type Mock = jest.Mock
const { prisma } = jest.requireMock('@/lib/db') as {
  prisma: Record<
    'skill' | 'session' | 'companyMember' | 'credential' | 'user' | 'attemptEvent',
    Record<string, Mock>
  >
}
const { companyCan } = jest.requireMock('@/lib/billing/entitlements') as { companyCan: Mock }

const PUBLIC_ID = '0123456789ab'
const skillProps = { params: Promise.resolve({ id: PUBLIC_ID }) }

const publicRow = {
  id: 'skill-1',
  publicId: PUBLIC_ID,
  name: 'Python',
  level: 'advanced',
  verified: true,
  verifiedAt: new Date('2026-12-01T00:00:00.000Z'),
  updatedAt: new Date('2026-12-01T00:00:00.000Z'),
  user: { name: 'Sample Person', shareableId: 'share123' },
}
const evidenceRow = {
  id: 'skill-1',
  user: { discoverableByEmployers: true },
  evidence: [
    {
      type: 'code',
      url: 'https://github.com/someone/project',
      fileUrl: null,
      fileName: null,
      description: 'My service',
      createdAt: new Date('2026-11-01T00:00:00Z'),
    },
  ],
  aiAnalyses: [
    {
      confidenceScore: 0.87,
      explanation: 'Strong, specific work.',
      createdAt: new Date('2026-11-03T00:00:00Z'),
      followUp: null,
    },
  ],
}

let db: ReturnType<typeof roundTrips>
const unhandled: unknown[] = []
const onUnhandled = (reason: unknown) => unhandled.push(reason)

beforeAll(() => process.on('unhandledRejection', onUnhandled))
afterAll(() => process.off('unhandledRejection', onUnhandled))

beforeEach(() => {
  jest.clearAllMocks()
  mockMemo.clear() // a new request
  unhandled.length = 0
  mockSignedIn = false
  db = roundTrips()
  prisma.skill.findFirst.mockImplementation(
    db.answers('skill.findFirst', (args) =>
      (args?.select as Record<string, unknown> | undefined)?.evidence ? evidenceRow : publicRow
    )
  )
  prisma.session.findUnique.mockImplementation(
    db.answers('session.findUnique', { userId: 'viewer-1', expiresAt: new Date(Date.now() + 1e9) })
  )
  prisma.companyMember.findFirst.mockImplementation(db.answers('companyMember.findFirst', null))
})

/** Next.js asks for the metadata and the page in the same request. */
const renderSkillPage = async () => {
  const [, page] = await Promise.all([skillMetadata(skillProps), PublicSkillPage(skillProps)])
  return renderToStaticMarkup(page)
}

describe('/v/{id}', () => {
  it('looks the skill up once for the page and its metadata', async () => {
    const html = await renderSkillPage()
    expect(html).toContain('Python')
    expect({ lookups: db.count('skill.findFirst'), roundTrips: db.elapsed() }).toEqual({
      lookups: 1,
      roundTrips: 2, // the skill and its holder
    })
  })

  it('checks a signed-in visitor’s session while the skill loads', async () => {
    mockSignedIn = true
    const html = await renderSkillPage()
    expect(html).toContain('shown to employers with a Nexus account')
    // skill + holder (2), with the session alongside; then the employer check (1)
    expect(db.elapsed()).toBe(3)
  })

  it('shows an employer the evidence after reading only the membership it needs', async () => {
    mockSignedIn = true
    prisma.companyMember.findFirst.mockImplementation(
      db.answers('companyMember.findFirst', {
        id: 'm1',
        role: 'recruiter',
        companyId: 'c1',
        company: { name: 'Acme', slug: 'acme' },
      })
    )
    companyCan.mockImplementation(
      db.answers('companyPlan.check', { allowed: true, plan: 'business' })
    )
    const html = await renderSkillPage()
    expect(html).toContain('Strong, specific work.')
    // skill + holder (2) beside the session; membership (1); plan (1);
    // the evidence: skill, holder, evidence, checks, follow-up (5)
    expect(db.elapsed()).toBe(9)
    expect(prisma.companyMember.findFirst.mock.calls[0][0].select.company).toBeUndefined()
  })

  it('lets search engines list the page only when its owner opted in, never before launch', async () => {
    const robots = async () => {
      mockMemo.clear() // a new request
      return (await skillMetadata(skillProps)).robots
    }
    const launched = process.env.PRELAUNCH_MODE
    try {
      delete process.env.PRELAUNCH_MODE
      expect(await robots()).toEqual({ index: false, follow: false })
      prisma.skill.findFirst.mockImplementation(
        db.answers('skill.findFirst', {
          ...publicRow,
          user: { ...publicRow.user, allowSearchIndexing: true },
        })
      )
      expect(await robots()).toEqual({ index: true, follow: true })
      process.env.PRELAUNCH_MODE = 'true'
      expect(await robots()).toEqual({ index: false, follow: false })
    } finally {
      if (launched === undefined) delete process.env.PRELAUNCH_MODE
      else process.env.PRELAUNCH_MODE = launched
    }
  })

  it('answers "no such page" without tripping over a failed session check', async () => {
    mockSignedIn = true
    prisma.skill.findFirst.mockImplementation(db.answers('skill.findFirst', null))
    prisma.session.findUnique.mockImplementation(
      db.fails('session.findUnique', new Error('db down'))
    )
    const html = await renderSkillPage()
    expect(html).toContain('No such skill page')
    await new Promise((resolve) => setTimeout(resolve, 10))
    expect(unhandled).toEqual([])
  })
})

const CREDENTIAL_ID = 'NX-ABCD-EFGH-JKLM'
const credentialProps = { params: Promise.resolve({ id: CREDENTIAL_ID }) }
const credentialRow = {
  id: CREDENTIAL_ID,
  userId: 'holder-1',
  attemptId: 'attempt-1',
  assessmentSlug: 'sql',
  skillName: 'SQL',
  level: 'Working level',
  mode: 'independent',
  identityLevel: 'A_SELF_ASSERTED',
  score: 84,
  rubricId: 'sql-core',
  rubricVersion: 1,
  challengeId: 'sales-cleanup',
  challengeVersion: 1,
  status: 'ACTIVE',
  issuedAt: new Date('2026-11-01T00:00:00Z'),
  expiresAt: new Date('2028-11-01T00:00:00Z'),
  revokedAt: null,
  revokedReason: null,
}

describe('/verify/{id}', () => {
  beforeEach(() => {
    prisma.credential.findUnique.mockImplementation(
      db.answers('credential.findUnique', credentialRow)
    )
    prisma.user.findUnique.mockImplementation(
      db.answers('user.findUnique', { name: 'Holder', publicProfile: true, shareableId: 'h1' })
    )
    prisma.attemptEvent.findMany.mockImplementation(
      db.answers('attemptEvent.findMany', [{ attemptId: 'attempt-1', type: 'lockdown', data: {} }])
    )
  })

  it('looks the credential up once, reading its holder and proctoring together', async () => {
    const [, page] = await Promise.all([
      credentialMetadata(credentialProps),
      VerifyCredentialPage(credentialProps),
    ])
    expect(renderToStaticMarkup(page)).toContain('Holder')
    expect({ lookups: db.count('credential.findUnique'), roundTrips: db.elapsed() }).toEqual({
      lookups: 1,
      // the credential (1), then its holder and proctoring level together (1)
      roundTrips: 2,
    })
  })

  it('gives the credential download the same lookup and round trips', async () => {
    // What /v/{id}/credential.json and credential.jwt build before signing.
    const credential = await buildCredential(CREDENTIAL_ID, 'https://nexus.example')
    expect(credential?.id).toBe(`https://nexus.example/v/${CREDENTIAL_ID}/credential.json`)
    expect({ lookups: db.count('credential.findUnique'), roundTrips: db.elapsed() }).toEqual({
      lookups: 1,
      roundTrips: 2,
    })
  })

  it('finds no credential when the holder is gone, even if proctoring fails', async () => {
    prisma.user.findUnique.mockImplementation(db.answers('user.findUnique', null))
    prisma.attemptEvent.findMany.mockImplementation(
      db.fails('attemptEvent.findMany', new Error('db down'))
    )
    expect(await publicCredential(CREDENTIAL_ID)).toBeNull()
  })

  it('still fails when the proctoring lookup fails for a real holder', async () => {
    prisma.attemptEvent.findMany.mockImplementation(
      db.fails('attemptEvent.findMany', new Error('db down'))
    )
    await expect(publicCredential(CREDENTIAL_ID)).rejects.toThrow('db down')
  })
})
