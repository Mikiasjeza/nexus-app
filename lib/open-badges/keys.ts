/**
 * The Open Badges issuer key (block 8). Server only.
 *
 * OB_ISSUER_PRIVATE_KEY (Vercel Secret): an Ed25519 private key, as the
 * base64 of its PKCS#8 DER bytes (what docs/OPEN_BADGES.md prints), or as a
 * PKCS#8 PEM. OB_ISSUER_KEY_ID (Vercel Config): a short name for the key,
 * such as key-2026-12. Without both, signed credentials are switched off and
 * the rest of the site works as before. The key itself is never logged.
 */

import { createPrivateKey, createPublicKey, type KeyObject } from 'node:crypto'

export type IssuerKeys = {
  keyId: string
  privateKey: KeyObject
  /** The public half as a JWK: kty, crv and x only, never "d". */
  publicJwk: { kty: 'OKP'; crv: 'Ed25519'; x: string }
}

const KEY_ID = /^[A-Za-z0-9._-]{1,64}$/

let cache: { raw: string; keyId: string; keys: IssuerKeys | null } | null = null
let warned = false

function parsePrivateKey(raw: string): KeyObject {
  const value = raw.trim().replace(/\\n/g, '\n')
  if (value.startsWith('-----BEGIN')) return createPrivateKey({ key: value, format: 'pem' })
  return createPrivateKey({ key: Buffer.from(value, 'base64'), format: 'der', type: 'pkcs8' })
}

/** The issuer key pair, or null when it isn't set up (or isn't a usable Ed25519 key). */
export function issuerKeys(): IssuerKeys | null {
  const raw = process.env.OB_ISSUER_PRIVATE_KEY ?? ''
  const keyId = (process.env.OB_ISSUER_KEY_ID ?? '').trim()
  if (cache && cache.raw === raw && cache.keyId === keyId) return cache.keys
  let keys: IssuerKeys | null = null
  if (raw.trim() && KEY_ID.test(keyId)) {
    try {
      const privateKey = parsePrivateKey(raw)
      if (privateKey.asymmetricKeyType !== 'ed25519') throw new Error('not an Ed25519 key')
      const jwk = createPublicKey(privateKey).export({ format: 'jwk' })
      keys = { keyId, privateKey, publicJwk: { kty: 'OKP', crv: 'Ed25519', x: String(jwk.x) } }
    } catch {
      // Say what is wrong without echoing any part of the value.
      if (!warned) console.warn('Open Badges: OB_ISSUER_PRIVATE_KEY is not a usable Ed25519 key.')
      warned = true
      keys = null
    }
  }
  cache = { raw, keyId, keys }
  return keys
}

/** Whether signed credentials are switched on. */
export function openBadgesEnabled(): boolean {
  return issuerKeys() !== null
}
