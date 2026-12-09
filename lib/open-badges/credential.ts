/**
 * Open Badges 3.0 credentials (block 8): what a verified skill or an
 * assessment credential looks like as a W3C verifiable credential, and its
 * proof as a VC-JWT signed with the issuer's Ed25519 key.
 *
 * Follows 1EdTech Open Badges 3.0 (VC Data Model 2.0 contexts, the
 * required OpenBadgeCredential, Profile, AchievementSubject, Achievement and
 * Criteria fields) and its "JSON Web Token Proof Format": the JWT payload is
 * the credential itself plus iss, jti, sub, nbf and exp; the JOSE header has
 * only alg, kid and typ "JWT".
 *
 * Only public facts go in: the holder's name, the skill or assessment, the
 * level and dates. Never evidence, AI reasoning, emails or internal ids.
 */

import { sign } from 'node:crypto'
import type { IssuerKeys } from './keys'

export const VC_CONTEXT = 'https://www.w3.org/ns/credentials/v2'
export const OB_CONTEXT = 'https://purl.imsglobal.org/spec/ob/v3p0/context-3.0.3.json'

/** Where the issuer's DID document lives, and the did:web name it gives. */
export function issuerDid(origin: string): string {
  const url = new URL(origin)
  // did:web: the host, with a port's ":" percent-encoded; path parts become ":".
  const path = url.pathname.replace(/\/+$/, '').split('/').filter(Boolean)
  return ['did:web', encodeURIComponent(url.host), ...path.map(encodeURIComponent)].join(':')
}

/** The verification method id that the JWT's kid names. */
export function issuerKeyRef(origin: string, keyId: string): string {
  return `${issuerDid(origin)}#${keyId}`
}

/** /.well-known/did.json: the issuer's DID document with its public key. */
export function didDocument(origin: string, keys: IssuerKeys) {
  const did = issuerDid(origin)
  const id = issuerKeyRef(origin, keys.keyId)
  return {
    '@context': ['https://www.w3.org/ns/did/v1', 'https://w3id.org/security/suites/jws-2020/v1'],
    id: did,
    verificationMethod: [
      { id, type: 'JsonWebKey2020', controller: did, publicKeyJwk: { ...keys.publicJwk } },
    ],
    assertionMethod: [id],
    authentication: [id],
  }
}

const trimOrigin = (origin: string) => origin.replace(/\/+$/, '')
const slug = (text: string) =>
  text
    .toLowerCase()
    .normalize('NFKD')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 80) || 'skill'
/** ISO date-time without milliseconds, as in the specification's examples. */
const isoSeconds = (date: string | Date) => new Date(date).toISOString().replace(/\.\d{3}Z$/, 'Z')

function issuerProfile(origin: string) {
  const base = trimOrigin(origin)
  return {
    id: issuerDid(base),
    type: ['Profile'],
    name: 'Nexus',
    url: base,
    description: 'Nexus checks the evidence behind people’s skills and verifies them.',
  }
}

function holderIdentifier(name: string) {
  return [{ type: 'IdentityObject', identityType: 'name', hashed: false, identityHash: name }]
}

export type OpenBadgeCredential = ReturnType<typeof skillCredential>

/** The public facts of a verified skill page (from loadPublicSkill). */
export type SkillFacts = {
  publicId: string
  skillName: string
  level: string
  levelLabel: string
  verifiedAt: string
  validUntil: string | null
  holder: { name: string; shareableId: string | null }
}

export function skillCredential(skill: SkillFacts, origin: string) {
  const base = trimOrigin(origin)
  const page = `${base}/v/${skill.publicId}`
  const name = `${skill.skillName} (${skill.levelLabel})`
  return {
    '@context': [VC_CONTEXT, OB_CONTEXT],
    id: `${page}/credential.json`,
    type: ['VerifiableCredential', 'OpenBadgeCredential'],
    issuer: issuerProfile(base),
    validFrom: isoSeconds(skill.verifiedAt),
    ...(skill.validUntil ? { validUntil: isoSeconds(skill.validUntil) } : {}),
    name: `${name}, verified by Nexus`,
    description: `${skill.holder.name} has a ${skill.skillName} skill that Nexus verified at the ${skill.levelLabel.toLowerCase()} level.`,
    credentialSubject: {
      id: skill.holder.shareableId ? `${base}/share/${skill.holder.shareableId}` : `${page}#holder`,
      type: ['AchievementSubject'],
      identifier: holderIdentifier(skill.holder.name),
      achievement: {
        id: `${base}/achievements/skill/${slug(skill.skillName)}/${slug(skill.level)}`,
        type: ['Achievement'],
        achievementType: 'Competency',
        name,
        description: `A ${skill.skillName} skill verified by Nexus at the ${skill.levelLabel.toLowerCase()} level.`,
        criteria: {
          id: `${base}/how-it-works`,
          narrative:
            'The holder submitted evidence of this skill (such as their own code or work). Nexus checked the evidence and judged it to show the skill at this level. A verification counts for 12 months.',
        },
        image: { id: `${page}/badge.png`, type: 'Image', caption: name },
      },
    },
  }
}

/** The public facts of an assessment credential (from publicCredential). */
export type AssessmentFacts = {
  id: string
  skillName: string
  title: string
  level: string
  modeLabel: string
  score: number
  issuedAt: string
  expiresAt: string
  slug?: string
  holder: { name: string; profilePath: string | null }
}

export function assessmentCredential(credential: AssessmentFacts, origin: string) {
  const base = trimOrigin(origin)
  const page = `${base}/verify/${credential.id}`
  const name = `${credential.title} (${credential.level})`
  return {
    '@context': [VC_CONTEXT, OB_CONTEXT],
    id: `${base}/v/${credential.id}/credential.json`,
    type: ['VerifiableCredential', 'OpenBadgeCredential'],
    issuer: issuerProfile(base),
    validFrom: isoSeconds(credential.issuedAt),
    validUntil: isoSeconds(credential.expiresAt),
    name: `${name}, a Nexus credential`,
    description: `${credential.holder.name} passed the Nexus ${credential.title} assessment (${credential.level.toLowerCase()}, ${credential.modeLabel.toLowerCase()}) with a score of ${credential.score}. Check it at ${page}.`,
    credentialSubject: {
      id: credential.holder.profilePath
        ? `${base}${credential.holder.profilePath}`
        : `${page}#holder`,
      type: ['AchievementSubject'],
      identifier: holderIdentifier(credential.holder.name),
      achievement: {
        id: `${base}/achievements/assessment/${slug(credential.slug ?? credential.title)}/${slug(credential.level)}`,
        type: ['Achievement'],
        achievementType: 'Assessment',
        name,
        description: `Passed the Nexus ${credential.title} assessment at the ${credential.level.toLowerCase()} level.`,
        criteria: {
          id: `${base}/assessments`,
          narrative:
            'The holder completed a timed, rubric-graded Nexus assessment and reached the pass mark. Assessment credentials count for 24 months.',
        },
      },
    },
  }
}

const b64url = (data: string | Buffer) => Buffer.from(data).toString('base64url')

/**
 * The credential as a compact JWS (VC-JWT). The payload is the credential
 * with the registered claims the Open Badges 3.0 JWT proof format requires.
 */
export function signCredentialJwt(
  credential: OpenBadgeCredential | ReturnType<typeof assessmentCredential>,
  origin: string,
  keys: IssuerKeys,
  now: Date = new Date()
): string {
  const header = { alg: 'EdDSA', kid: issuerKeyRef(trimOrigin(origin), keys.keyId), typ: 'JWT' }
  const seconds = (iso: string) => Math.floor(new Date(iso).getTime() / 1000)
  const payload = {
    ...credential,
    iss: credential.issuer.id,
    jti: credential.id,
    sub: credential.credentialSubject.id,
    nbf: seconds(credential.validFrom),
    ...('validUntil' in credential && credential.validUntil
      ? { exp: seconds(credential.validUntil) }
      : {}),
    iat: Math.floor(now.getTime() / 1000),
  }
  const input = `${b64url(JSON.stringify(header))}.${b64url(JSON.stringify(payload))}`
  const signature = sign(null, Buffer.from(input), keys.privateKey)
  return `${input}.${b64url(signature)}`
}
