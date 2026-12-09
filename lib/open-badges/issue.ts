/**
 * Finding the credential behind /v/{id}/credential.json (block 8).
 *
 * {id} is either a skill page's public id (12 hex characters) or an
 * assessment credential id (NX-XXXX-XXXX-XXXX). The same visibility rules as
 * the pages apply: a skill credential exists only while /v/{id} exists
 * (public passport, public, published, verified skill: decision 4); an
 * assessment credential exists while its /verify page shows it as valid or
 * expired (not revoked or replaced), and never for the guest sample.
 */

import { NextResponse } from 'next/server'
import { getAppUrl } from '@/lib/config/env'
import {
  CREDENTIAL_ID_PATTERN,
  normaliseCredentialId,
  publicCredential,
} from '@/lib/assessments/verify'
import { verificationExpiresAt } from '@/lib/skills/expiry'
import { isPublicSkillId, loadPublicSkill } from '@/lib/skills/public-page'
import { assessmentCredential, signCredentialJwt, skillCredential } from './credential'
import { issuerKeys } from './keys'

export const NOT_AVAILABLE_MESSAGE =
  'Open Badge credentials are not available yet. The verified skill page itself still works.'

type Built = ReturnType<typeof skillCredential> | ReturnType<typeof assessmentCredential>

/** The unsigned credential for an id, or null when there is none to show. */
export async function buildCredential(rawId: string, origin: string): Promise<Built | null> {
  const id = rawId.trim()
  if (isPublicSkillId(id.toLowerCase())) {
    const skill = await loadPublicSkill(id)
    if (!skill) return null
    if (!skill.verifiedAt) throw new Error('Verified skill has no verified date yet')
    // Valid for 12 months from the verified date (decision 9, block 6's helper).
    const validUntil = verificationExpiresAt(skill.verifiedAt)?.toISOString() ?? null
    return skillCredential({ ...skill, verifiedAt: skill.verifiedAt, validUntil }, origin)
  }
  const credentialId = normaliseCredentialId(id)
  if (!CREDENTIAL_ID_PATTERN.test(credentialId)) return null
  const credential = await publicCredential(credentialId)
  if (!credential || credential.sample) return null
  if (credential.status !== 'ACTIVE' && credential.status !== 'EXPIRED') return null
  return assessmentCredential(credential, origin)
}

const json = (body: unknown, status: number, extra: Record<string, string> = {}) =>
  NextResponse.json(body, {
    status,
    headers: { 'Cache-Control': 'no-store', ...extra },
  })

/**
 * Answer a credential request. format 'json' gives the readable credential;
 * 'jwt' gives the signed VC-JWT (the verifiable form a badge wallet imports).
 */
export async function credentialResponse(rawId: string, format: 'json' | 'jwt'): Promise<Response> {
  const keys = issuerKeys()
  if (!keys) return json({ error: NOT_AVAILABLE_MESSAGE, status: 'not_available' }, 503)
  const origin = getAppUrl()
  let credential: Built | null
  try {
    credential = await buildCredential(decodeURIComponent(rawId), origin)
  } catch (error) {
    console.error('Open Badge lookup failed:', error instanceof Error ? error.message : error)
    return json({ error: 'Can’t check right now. Try again in a few minutes.' }, 503)
  }
  if (!credential) return json({ error: 'No such credential.' }, 404)

  const jwt = signCredentialJwt(credential, origin, keys)
  const name = `nexus-open-badge-${rawId.toLowerCase().replace(/[^a-z0-9-]/g, '')}`
  if (format === 'jwt') {
    return new Response(jwt, {
      status: 200,
      headers: {
        'Content-Type': 'application/jwt; charset=utf-8',
        'Content-Disposition': `attachment; filename="${name}.jwt"`,
        'Cache-Control': 'no-store',
      },
    })
  }
  return json(credential, 200, {
    'Content-Type': 'application/ld+json; charset=utf-8',
    Link: `<${credential.id.replace(/\.json$/, '.jwt')}>; rel="alternate"; type="application/jwt"`,
  })
}
