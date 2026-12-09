/**
 * @jest-environment node
 */

import { createPublicKey, generateKeyPairSync, verify } from 'node:crypto'
import {
  OB_CONTEXT,
  VC_CONTEXT,
  assessmentCredential,
  didDocument,
  issuerDid,
  signCredentialJwt,
  skillCredential,
} from '@/lib/open-badges/credential'
import { issuerKeys, openBadgesEnabled } from '@/lib/open-badges/keys'

const ENV = { ...process.env }
afterEach(() => {
  process.env = { ...ENV }
})

/** A throwaway key, made fresh for each run; never a committed one. */
function setThrowawayKey(format: 'der' | 'pem' = 'der') {
  const { privateKey } = generateKeyPairSync('ed25519')
  process.env.OB_ISSUER_PRIVATE_KEY =
    format === 'der'
      ? privateKey.export({ type: 'pkcs8', format: 'der' }).toString('base64')
      : String(privateKey.export({ type: 'pkcs8', format: 'pem' }))
  process.env.OB_ISSUER_KEY_ID = 'key-test'
}

const ORIGIN = 'https://nexus.example'
const SKILL = {
  publicId: '0123456789ab',
  skillName: 'Python',
  level: 'advanced',
  levelLabel: 'Advanced',
  verifiedAt: '2026-12-01T10:00:00.000Z',
  validUntil: '2027-12-01T10:00:00.000Z',
  holder: { name: 'Sample Person', shareableId: 'share123' },
}

const decode = (part: string) => JSON.parse(Buffer.from(part, 'base64url').toString('utf8'))

describe('issuer keys', () => {
  it('are off without both variables', () => {
    delete process.env.OB_ISSUER_PRIVATE_KEY
    delete process.env.OB_ISSUER_KEY_ID
    expect(issuerKeys()).toBeNull()
    setThrowawayKey()
    delete process.env.OB_ISSUER_KEY_ID
    expect(openBadgesEnabled()).toBe(false)
  })

  it('read a base64 PKCS#8 key or a PEM, and publish only the public half', () => {
    for (const format of ['der', 'pem'] as const) {
      setThrowawayKey(format)
      const keys = issuerKeys()
      expect(keys).not.toBeNull()
      expect(Object.keys(keys!.publicJwk).sort()).toEqual(['crv', 'kty', 'x'])
    }
  })

  it('treat a broken or non-Ed25519 key as not set up, without logging it', () => {
    const warn = jest.spyOn(console, 'warn').mockImplementation(() => {})
    process.env.OB_ISSUER_KEY_ID = 'key-test'
    process.env.OB_ISSUER_PRIVATE_KEY = 'not-a-key'
    expect(issuerKeys()).toBeNull()
    const rsa = generateKeyPairSync('rsa', { modulusLength: 1024 }).privateKey
    process.env.OB_ISSUER_PRIVATE_KEY = rsa
      .export({ type: 'pkcs8', format: 'der' })
      .toString('base64')
    expect(issuerKeys()).toBeNull()
    for (const call of warn.mock.calls) expect(String(call)).not.toContain('not-a-key')
  })
})

describe('did:web', () => {
  it('uses the site’s own host, encoding a port', () => {
    expect(issuerDid('https://nexusverified.com')).toBe('did:web:nexusverified.com')
    expect(issuerDid('http://localhost:3000/')).toBe('did:web:localhost%3A3000')
  })

  it('publishes one Ed25519 key for assertions, without the private part', () => {
    setThrowawayKey()
    const doc = didDocument(ORIGIN, issuerKeys()!)
    expect(doc.id).toBe('did:web:nexus.example')
    expect(doc.verificationMethod).toHaveLength(1)
    expect(doc.verificationMethod[0].id).toBe('did:web:nexus.example#key-test')
    expect(doc.verificationMethod[0].publicKeyJwk).toMatchObject({ kty: 'OKP', crv: 'Ed25519' })
    expect(doc.verificationMethod[0].publicKeyJwk).not.toHaveProperty('d')
    expect(doc.assertionMethod).toEqual(['did:web:nexus.example#key-test'])
    expect(JSON.stringify(doc)).not.toContain(process.env.OB_ISSUER_PRIVATE_KEY)
  })
})

describe('Open Badges 3.0 skill credential', () => {
  const credential = skillCredential(SKILL, ORIGIN)

  it('has every required OpenBadgeCredential field', () => {
    expect(credential['@context']).toEqual([VC_CONTEXT, OB_CONTEXT])
    expect(credential.type).toEqual(['VerifiableCredential', 'OpenBadgeCredential'])
    expect(credential.id).toBe('https://nexus.example/v/0123456789ab/credential.json')
    expect(credential.issuer).toMatchObject({
      id: 'did:web:nexus.example',
      type: ['Profile'],
      name: 'Nexus',
    })
    expect(credential.name).toEqual(expect.any(String))
    expect(credential.credentialSubject.type).toEqual(['AchievementSubject'])
    expect(credential.credentialSubject.id).toBe('https://nexus.example/share/share123')
    const a = credential.credentialSubject.achievement
    expect(a.type).toEqual(['Achievement'])
    expect(a.id).toMatch(/^https:\/\//)
    expect(a.name).toBe('Python (Advanced)')
    expect(a.description).toEqual(expect.any(String))
    expect(a.criteria.narrative).toEqual(expect.any(String))
  })

  it('is valid from the verified date for 12 months', () => {
    expect(credential.validFrom).toBe('2026-12-01T10:00:00Z')
    expect(credential.validUntil).toBe('2027-12-01T10:00:00Z')
  })

  it('carries no evidence, reasoning, email or internal id', () => {
    const text = JSON.stringify(credential).toLowerCase()
    for (const word of ['evidence"', 'reasoning', 'aianalysis', 'email', 'userid', '"skillid'])
      expect(text).not.toContain(word)
  })
})

describe('VC-JWT proof', () => {
  it('verifies with the public key published in did.json', () => {
    setThrowawayKey()
    const keys = issuerKeys()!
    const credential = skillCredential(SKILL, ORIGIN)
    const jwt = signCredentialJwt(credential, ORIGIN, keys, new Date('2026-12-09T00:00:00Z'))
    const [h, p, s] = jwt.split('.')

    const header = decode(h)
    expect(header).toEqual({ alg: 'EdDSA', kid: 'did:web:nexus.example#key-test', typ: 'JWT' })

    // Resolve the kid against the DID document, as a verifier would.
    const doc = didDocument(ORIGIN, keys)
    const method = doc.verificationMethod.find((m) => m.id === header.kid)!
    const publicKey = createPublicKey({ key: method.publicKeyJwk, format: 'jwk' })
    expect(verify(null, Buffer.from(`${h}.${p}`), publicKey, Buffer.from(s, 'base64url'))).toBe(
      true
    )
    // A changed payload fails.
    const tampered = Buffer.from(JSON.stringify({ ...decode(p), name: 'x' })).toString('base64url')
    expect(
      verify(null, Buffer.from(`${h}.${tampered}`), publicKey, Buffer.from(s, 'base64url'))
    ).toBe(false)

    const payload = decode(p)
    expect(payload.iss).toBe(credential.issuer.id)
    expect(payload.jti).toBe(credential.id)
    expect(payload.sub).toBe(credential.credentialSubject.id)
    expect(new Date(payload.nbf * 1000).toISOString()).toBe('2026-12-01T10:00:00.000Z')
    expect(new Date(payload.exp * 1000).toISOString()).toBe('2027-12-01T10:00:00.000Z')
    expect(payload.credentialSubject).toEqual(credential.credentialSubject)
  })
})

describe('Open Badges 3.0 assessment credential', () => {
  it('has the required fields and its own 24-month dates', () => {
    const c = assessmentCredential(
      {
        id: 'NX-ABCD-EFGH-JKLM',
        skillName: 'SQL',
        title: 'SQL',
        level: 'Working level',
        modeLabel: 'Independent',
        score: 84,
        issuedAt: '2026-01-01T00:00:00.000Z',
        expiresAt: '2028-01-01T00:00:00.000Z',
        holder: { name: 'Sample Person', profilePath: null },
      },
      ORIGIN
    )
    expect(c.type).toEqual(['VerifiableCredential', 'OpenBadgeCredential'])
    expect(c.id).toBe('https://nexus.example/v/NX-ABCD-EFGH-JKLM/credential.json')
    expect(c.credentialSubject.id).toBe('https://nexus.example/verify/NX-ABCD-EFGH-JKLM#holder')
    expect(c.credentialSubject.achievement).toMatchObject({
      type: ['Achievement'],
      name: 'SQL (Working level)',
    })
    expect(c.validFrom).toBe('2026-01-01T00:00:00Z')
    expect(c.validUntil).toBe('2028-01-01T00:00:00Z')
  })
})
