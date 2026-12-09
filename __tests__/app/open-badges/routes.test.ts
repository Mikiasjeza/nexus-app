/**
 * @jest-environment node
 */

import { createPublicKey, generateKeyPairSync, verify } from 'node:crypto'
import { GET as getJson } from '@/app/v/[id]/credential.json/route'
import { GET as getJwt } from '@/app/v/[id]/credential.jwt/route'
import { GET as getDid } from '@/app/.well-known/did.json/route'

jest.mock('@/lib/config/env', () => ({ getAppUrl: () => 'https://nexus.example' }))
jest.mock('@/lib/skills/verified-at', () => ({ fillMissingVerifiedAt: jest.fn() }))
jest.mock('@/lib/assessments/verify', () => ({
  CREDENTIAL_ID_PATTERN: /^NX-[0-9A-Z]{4}-[0-9A-Z]{4}-[0-9A-Z]{4}$/,
  normaliseCredentialId: (raw: string) => raw.trim().toUpperCase(),
  publicCredential: jest.fn(),
}))

/**
 * A small in-memory skill table. findFirst applies the where clause that
 * the real page uses, so these tests check the real visibility rules.
 */
type Row = {
  id: string
  publicId: string
  name: string
  level: string
  verified: boolean
  visibility: string
  status: string
  verifiedAt: Date | null
  updatedAt: Date
  evidence: string
  aiAnalysis: string
  user: { name: string; shareableId: string; publicProfile: boolean; email: string }
}
const ROWS: Row[] = []
jest.mock('@/lib/db', () => ({
  prisma: {
    skill: {
      findFirst: jest.fn(async ({ where, select }) => {
        const row = ROWS.find(
          (r) =>
            r.publicId === where.publicId &&
            r.verified === where.verified &&
            r.visibility === where.visibility &&
            r.status === where.status &&
            r.user.publicProfile === where.user.publicProfile &&
            // Block 6: verified within the last 12 months (or not dated yet).
            (!where.OR ||
              where.OR.some((c: { verifiedAt: null | { gt: Date } }) =>
                c.verifiedAt === null
                  ? r.verifiedAt === null
                  : r.verifiedAt !== null && r.verifiedAt > c.verifiedAt.gt
              ))
        )
        if (!row) return null
        // Return only what was selected, like Prisma.
        const out: Record<string, unknown> = {}
        for (const key of Object.keys(select)) {
          if (key === 'user') {
            out.user = Object.fromEntries(
              Object.keys(select.user.select).map((k) => [k, row.user[k as keyof Row['user']]])
            )
          } else out[key] = row[key as keyof Row]
        }
        return out
      }),
    },
  },
}))

const { publicCredential } = jest.requireMock('@/lib/assessments/verify') as {
  publicCredential: jest.Mock
}

const base = (over: Partial<Row>): Row => ({
  id: 'internal-skill-id',
  publicId: '0123456789ab',
  name: 'Python',
  level: 'advanced',
  verified: true,
  visibility: 'public',
  status: 'published',
  verifiedAt: new Date('2026-12-01T10:00:00Z'),
  updatedAt: new Date('2026-12-01T10:00:00Z'),
  evidence: 'SECRET-EVIDENCE-TEXT',
  aiAnalysis: 'SECRET-AI-REASONING',
  user: {
    name: 'Sample Person',
    shareableId: 'share123',
    publicProfile: true,
    email: 'holder@example.invalid',
  },
  ...over,
})

ROWS.push(
  base({}),
  base({ publicId: 'aaaaaaaaaaaa', visibility: 'private' }),
  base({ publicId: 'bbbbbbbbbbbb', status: 'draft' }),
  base({ publicId: 'cccccccccccc', verified: false }),
  base({ publicId: 'ffffffffffff', verifiedAt: new Date('2024-01-01T00:00:00Z') }),
  base({
    publicId: 'dddddddddddd',
    user: { ...base({}).user, publicProfile: false },
  })
)

const ENV = { ...process.env }
function setThrowawayKey() {
  const { privateKey } = generateKeyPairSync('ed25519')
  process.env.OB_ISSUER_PRIVATE_KEY = privateKey
    .export({ type: 'pkcs8', format: 'der' })
    .toString('base64')
  process.env.OB_ISSUER_KEY_ID = 'key-test'
}
afterEach(() => {
  process.env = { ...ENV }
  jest.clearAllMocks()
})

const params = (id: string) => ({ params: Promise.resolve({ id }) })
const req = (path: string) => new Request(`https://nexus.example${path}`)

describe('without the issuer key', () => {
  beforeEach(() => {
    delete process.env.OB_ISSUER_PRIVATE_KEY
    delete process.env.OB_ISSUER_KEY_ID
  })

  it('credential routes answer 503 "not available yet" as JSON', async () => {
    for (const get of [getJson, getJwt]) {
      const res = await get(req('/v/0123456789ab/credential.json'), params('0123456789ab'))
      expect(res.status).toBe(503)
      const body = await res.json()
      expect(body.status).toBe('not_available')
      expect(body.error).toMatch(/not available yet/)
    }
  })

  it('did.json answers 404', async () => {
    expect(getDid().status).toBe(404)
  })
})

describe('with the issuer key', () => {
  beforeEach(setThrowawayKey)

  it('serves the credential for a public, published, verified skill on a public passport', async () => {
    const res = await getJson(req('/v/0123456789ab/credential.json'), params('0123456789ab'))
    expect(res.status).toBe(200)
    const credential = await res.json()
    expect(credential.type).toContain('OpenBadgeCredential')
    expect(credential.validUntil).toBe('2027-12-01T10:00:00Z')
    const text = JSON.stringify(credential)
    for (const secret of [
      'SECRET-EVIDENCE-TEXT',
      'SECRET-AI-REASONING',
      'holder@example',
      'internal-skill-id',
    ])
      expect(text).not.toContain(secret)
  })

  it('serves a signed JWT that verifies with the key in did.json', async () => {
    const res = await getJwt(req('/v/0123456789ab/credential.jwt'), params('0123456789ab'))
    expect(res.status).toBe(200)
    expect(res.headers.get('content-disposition')).toContain('attachment')
    const jwt = await res.text()
    const [h, p, s] = jwt.split('.')
    const header = JSON.parse(Buffer.from(h, 'base64url').toString())
    const doc = await getDid().json()
    expect(doc.id).toBe('did:web:nexus.example')
    const method = doc.verificationMethod.find((m: { id: string }) => m.id === header.kid)
    expect(method).toBeDefined()
    const key = createPublicKey({ key: method.publicKeyJwk, format: 'jwk' })
    expect(verify(null, Buffer.from(`${h}.${p}`), key, Buffer.from(s, 'base64url'))).toBe(true)
    const payload = JSON.parse(Buffer.from(p, 'base64url').toString())
    expect(payload.iss).toBe('did:web:nexus.example')
    expect(JSON.stringify(payload)).not.toContain('SECRET-EVIDENCE-TEXT')
  })

  it.each([
    ['private skill', 'aaaaaaaaaaaa'],
    ['unpublished skill', 'bbbbbbbbbbbb'],
    ['unverified skill', 'cccccccccccc'],
    ['private passport', 'dddddddddddd'],
    ['verification older than 12 months', 'ffffffffffff'],
    ['unknown id', 'eeeeeeeeeeee'],
    ['internal id', 'internal-skill-id'],
  ])('gives 404 for a %s', async (_label, id) => {
    for (const get of [getJson, getJwt]) {
      const res = await get(req(`/v/${id}/credential.json`), params(id))
      expect(res.status).toBe(404)
    }
  })

  const assessment = (over: Record<string, unknown> = {}) => ({
    id: 'NX-ABCD-EFGH-JKLM',
    holder: { name: 'Sample Person', profilePath: '/share/share123' },
    skillName: 'SQL',
    title: 'SQL',
    level: 'Working level',
    modeLabel: 'Independent',
    score: 84,
    status: 'ACTIVE',
    issuedAt: '2026-01-01T00:00:00.000Z',
    expiresAt: '2028-01-01T00:00:00.000Z',
    sample: false,
    ...over,
  })

  it('serves an assessment credential that is valid', async () => {
    publicCredential.mockResolvedValue(assessment())
    const res = await getJson(
      req('/v/nx-abcd-efgh-jklm/credential.json'),
      params('nx-abcd-efgh-jklm')
    )
    expect(res.status).toBe(200)
    expect(publicCredential).toHaveBeenCalledWith('NX-ABCD-EFGH-JKLM')
    const c = await res.json()
    expect(c.validUntil).toBe('2028-01-01T00:00:00Z')
    expect(c.credentialSubject.id).toBe('https://nexus.example/share/share123')
  })

  it.each([['REVOKED'], ['SUPERSEDED']])(
    'gives 404 for a %s assessment credential',
    async (status) => {
      publicCredential.mockResolvedValue(assessment({ status }))
      const res = await getJwt(
        req('/v/NX-ABCD-EFGH-JKLM/credential.jwt'),
        params('NX-ABCD-EFGH-JKLM')
      )
      expect(res.status).toBe(404)
    }
  )

  it('gives 404 for the guest sample and unknown assessment ids', async () => {
    publicCredential.mockResolvedValue(assessment({ sample: true }))
    expect((await getJson(req('/v/x'), params('NX-SAMP-LE00-0001'))).status).toBe(404)
    publicCredential.mockResolvedValue(null)
    expect((await getJson(req('/v/x'), params('NX-ZZZZ-ZZZZ-ZZZZ'))).status).toBe(404)
  })

  it('answers 503, not a crash, when the database fails', async () => {
    jest.spyOn(console, 'error').mockImplementation(() => {})
    publicCredential.mockRejectedValue(new Error('db down'))
    const res = await getJson(req('/v/x'), params('NX-ABCD-EFGH-JKLM'))
    expect(res.status).toBe(503)
  })
})
