import { NextResponse } from 'next/server'
import { getSessionUserId } from '@/lib/auth/session'
import { recordSkillLinkView } from '@/lib/skills/link-views'
import { rateLimit } from '@/lib/utils/rateLimit'

/**
 * POST /api/v/{publicId}/view: count one view of a public skill page.
 * Public. Answers 204 whether or not the view was counted, so the beacon
 * can't be used to find out which ids exist.
 */
export async function POST(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params
  try {
    const ip = request.headers.get('x-forwarded-for')?.split(',')[0]?.trim() || 'unknown'
    // The address is only a key for this in-memory limit; it is never stored.
    const limit = rateLimit(`skill-view:${ip}:${id}`, { maxRequests: 10, windowMs: 60 * 60 * 1000 })
    if (limit.allowed) {
      const viewerId = await getSessionUserId().catch(() => null)
      await recordSkillLinkView(id, viewerId)
    }
  } catch (error) {
    // A failed count must never show as an error to the visitor.
    console.error('Skill page view failed:', error)
  }
  return new NextResponse(null, { status: 204 })
}
