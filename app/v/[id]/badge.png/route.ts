import { NextResponse } from 'next/server'
import { loadPublicSkill } from '@/lib/skills/public-page'
import { renderSkillBadge } from '@/lib/skills/skill-images'

/** GET /v/{publicId}/badge.png: the downloadable badge for a verified skill. */
export async function GET(_request: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params
  let skill = null
  try {
    skill = await loadPublicSkill(decodeURIComponent(id))
  } catch (error) {
    console.error('Skill badge lookup failed:', error)
    return NextResponse.json({ error: 'Unavailable' }, { status: 503 })
  }
  if (!skill) return NextResponse.json({ error: 'Not found' }, { status: 404 })

  const image = renderSkillBadge(skill)
  const headers = new Headers(image.headers)
  headers.set('Content-Disposition', `attachment; filename="nexus-${skill.publicId}.png"`)
  // Short cache, so making the skill private stops the badge soon after.
  headers.set('Cache-Control', 'public, max-age=300')
  return new Response(image.body, { status: 200, headers })
}
