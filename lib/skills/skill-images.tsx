import { ImageResponse } from 'next/og'
import { CELL_RADIUS, MARK_CELLS, MARK_VIEWBOX } from '@/lib/brand/nexus-mark'
import type { PublicSkill } from './public-page'

/** Charcoal palette (docs/DESIGN.md), written out because images can't read CSS. */
const INK = '#f4f3ef'
const MUTED = '#b8b6b0'
const GROUND = '#171717'
const ORANGE = '#fe7141'

const monthYear = (iso: string | null) =>
  iso ? new Date(iso).toLocaleDateString('en-GB', { month: 'long', year: 'numeric' }) : null

function Mark({ size }: { size: number }) {
  return (
    <svg width={size} height={size} viewBox={MARK_VIEWBOX}>
      {MARK_CELLS.map((c) => (
        <rect
          key={`${c.x}-${c.y}`}
          x={c.x}
          y={c.y}
          width={c.size}
          height={c.size}
          rx={CELL_RADIUS}
          fill={c.accent ? ORANGE : INK}
        />
      ))}
    </svg>
  )
}

/**
 * The link-preview card for /v/{id}. It shows only the person's name and the
 * skill (privacy: no evidence, no scores). Without a page it is a plain card.
 */
export function renderSkillShareCard(skill: PublicSkill | null) {
  const size = { width: 1200, height: 630 }
  return new ImageResponse(
    <div
      style={{
        width: '100%',
        height: '100%',
        display: 'flex',
        flexDirection: 'column',
        justifyContent: 'space-between',
        background: GROUND,
        color: INK,
        padding: 72,
        fontFamily: 'sans-serif',
      }}
    >
      <div style={{ display: 'flex', alignItems: 'center', gap: 24 }}>
        <Mark size={64} />
        <div style={{ fontSize: 30, color: MUTED, letterSpacing: 4, textTransform: 'uppercase' }}>
          Verified by Nexus
        </div>
      </div>
      <div style={{ display: 'flex', flexDirection: 'column' }}>
        <div style={{ fontSize: 40, color: MUTED }}>{skill ? skill.holder.name : 'Nexus'}</div>
        <div
          style={{ fontSize: 96, lineHeight: 1, letterSpacing: -4, marginTop: 20, maxWidth: 1040 }}
        >
          {skill ? skill.skillName : 'Verified skills'}
        </div>
      </div>
      <div style={{ display: 'flex', alignItems: 'center', gap: 20, fontSize: 30 }}>
        <div style={{ width: 120, height: 16, background: ORANGE }} />
        <div style={{ color: MUTED }}>{skill ? skill.levelLabel : 'Show what you can do.'}</div>
      </div>
    </div>,
    size
  )
}

/** The downloadable badge: a square with the mark, the skill, level and date. */
export function renderSkillBadge(skill: PublicSkill) {
  const verified = monthYear(skill.verifiedAt)
  return new ImageResponse(
    <div
      style={{
        width: '100%',
        height: '100%',
        display: 'flex',
        flexDirection: 'column',
        justifyContent: 'space-between',
        background: GROUND,
        color: INK,
        padding: 56,
        fontFamily: 'sans-serif',
        borderTop: `24px solid ${ORANGE}`,
      }}
    >
      <div style={{ display: 'flex', alignItems: 'center', gap: 20 }}>
        <Mark size={72} />
        <div style={{ fontSize: 26, color: MUTED, letterSpacing: 3, textTransform: 'uppercase' }}>
          Verified by Nexus
        </div>
      </div>
      <div style={{ display: 'flex', flexDirection: 'column' }}>
        <div style={{ fontSize: 76, lineHeight: 1.02, letterSpacing: -3 }}>{skill.skillName}</div>
        <div style={{ fontSize: 34, color: ORANGE, marginTop: 20 }}>{skill.levelLabel}</div>
      </div>
      <div style={{ display: 'flex', flexDirection: 'column', fontSize: 26, color: MUTED }}>
        <div style={{ color: INK }}>{skill.holder.name}</div>
        {verified && <div style={{ marginTop: 6 }}>{`Verified ${verified}`}</div>}
      </div>
    </div>,
    { width: 600, height: 600 }
  )
}
