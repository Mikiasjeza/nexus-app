import { CELL_RADIUS, MARK_ACCENT, MARK_CELLS, MARK_VIEWBOX } from '@/lib/brand/nexus-mark'

type NexusLogoProps = {
  /** Height of the logo in px; the mark and the word scale with it. */
  size?: number
  className?: string
}

/**
 * The logo: the pixel-N mark in the page's ink with one violet (verified) cell,
 * followed by "nexus". Light on a dark page, dark on a light one.
 * Decorative wrapper only: links go outside.
 */
export default function NexusLogo({ size = 48, className = '' }: NexusLogoProps) {
  const markSize = Math.round(size * 0.62)
  return (
    <span
      className={`inline-flex items-center font-semibold leading-none tracking-[-0.045em] text-ink ${className}`}
      style={{ height: size, gap: Math.round(size * 0.22), fontSize: size * 0.5 }}
    >
      <svg width={markSize} height={markSize} viewBox={MARK_VIEWBOX} aria-hidden="true">
        {MARK_CELLS.map((c) => (
          <rect
            key={`${c.x}-${c.y}`}
            x={c.x}
            y={c.y}
            width={c.size}
            height={c.size}
            rx={CELL_RADIUS}
            fill={c.accent ? MARK_ACCENT : 'currentColor'}
          />
        ))}
      </svg>
      <span>nexus</span>
    </span>
  )
}
