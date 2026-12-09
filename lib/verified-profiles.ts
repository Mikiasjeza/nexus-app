/** Shared shape of the design, data and writing profiles a person proves they own (plan block 7). */

import { NextResponse } from 'next/server'
import { dbErrorResponse } from '@/lib/db-error'
import { ownershipToken } from '@/lib/integrations/link-evidence'

export const MAX_VERIFIED_PROFILES = 10

export const verifiedProfileSelect = {
  id: true,
  platform: true,
  url: true,
  code: true,
  verifiedAt: true,
  checkedAt: true,
} as const

type ProfileRow = {
  id: string
  platform: string
  url: string
  code: string
  verifiedAt: Date | null
  checkedAt: Date | null
}

export type VerifiedProfileDto = {
  id: string
  platform: string
  url: string
  /** What the person pastes into the profile's bio, e.g. "nexus:3f9a1c2b". */
  token: string
  verifiedAt: string | null
  checkedAt: string | null
}

export function serializeVerifiedProfile(profile: ProfileRow): VerifiedProfileDto {
  return {
    id: profile.id,
    platform: profile.platform,
    url: profile.url,
    token: ownershipToken(profile.code),
    verifiedAt: profile.verifiedAt?.toISOString() ?? null,
    checkedAt: profile.checkedAt?.toISOString() ?? null,
  }
}

export function profileErrorResponse(error: unknown, label: string): NextResponse {
  console.error(`${label}:`, error)
  return (
    dbErrorResponse(error) ?? NextResponse.json({ error: 'Something went wrong' }, { status: 500 })
  )
}
