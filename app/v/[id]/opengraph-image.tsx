import { loadPublicSkill } from '@/lib/skills/public-page'
import { renderSkillShareCard } from '@/lib/skills/skill-images'

export const alt = 'A skill verified by Nexus'
export const size = { width: 1200, height: 630 }
export const contentType = 'image/png'

/** The link-preview card for a public skill page (chats, LinkedIn posts). */
export default async function OpengraphImage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params
  const skill = await loadPublicSkill(decodeURIComponent(id)).catch(() => null)
  return renderSkillShareCard(skill)
}
