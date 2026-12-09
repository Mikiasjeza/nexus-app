import { NextResponse } from 'next/server'
import { getAppUrl } from '@/lib/config/env'
import { didDocument } from '@/lib/open-badges/credential'
import { issuerKeys } from '@/lib/open-badges/keys'

export const dynamic = 'force-dynamic'

/**
 * /.well-known/did.json: the did:web document for Nexus as an Open Badges
 * issuer, with its Ed25519 public key. 404 until the issuer key is set up.
 */
export function GET() {
  const keys = issuerKeys()
  if (!keys) return NextResponse.json({ error: 'Not found' }, { status: 404 })
  return NextResponse.json(didDocument(getAppUrl(), keys), {
    headers: {
      'Content-Type': 'application/did+json; charset=utf-8',
      'Cache-Control': 'public, max-age=300',
    },
  })
}
