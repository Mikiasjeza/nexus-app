import { ImageResponse } from 'next/og'
import { CELL_RADIUS, MARK_CELLS, MARK_VIEWBOX } from './nexus-mark'

/** Accent cell colour in images, where CSS variables aren't available. */
export const MARK_ACCENT = '#fe7141'

/** The mark in white on a black square, as a PNG of the given size. */
export function renderNexusIcon(size: number) {
  // Small icons need bolder cells to stay legible, so fill more of the square.
  const mark = Math.round(size * (size <= 32 ? 0.84 : 0.62))
  return new ImageResponse(
    <div
      style={{
        width: '100%',
        height: '100%',
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
        background: '#0b0b0b',
      }}
    >
      <svg width={mark} height={mark} viewBox={MARK_VIEWBOX}>
        {MARK_CELLS.map((c) => (
          <rect
            key={`${c.x}-${c.y}`}
            x={c.x}
            y={c.y}
            width={c.size}
            height={c.size}
            rx={CELL_RADIUS}
            fill={c.accent ? MARK_ACCENT : '#ffffff'}
          />
        ))}
      </svg>
    </div>,
    { width: size, height: size }
  )
}
