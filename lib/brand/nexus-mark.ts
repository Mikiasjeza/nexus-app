/**
 * The Nexus mark: an N built from rounded square cells, one cell per proven
 * skill. The top-right cell is the accent ("verified"). Drawn on a 64×64 grid.
 */

export const MARK_VIEWBOX = '0 0 64 64'

const PATTERN = ['X...X', 'XX..X', 'X.X.X', 'X..XX', 'X...X']
const STEP = 13.25
const CELL = 11
export const CELL_RADIUS = 2.5

/** The verified cell's colour: Nexus violet, the same in every theme. */
export const MARK_ACCENT = '#8b7bff'

/** Every filled cell; `accent` marks the verified one. */
export const MARK_CELLS = PATTERN.flatMap((row, y) =>
  [...row].flatMap((c, x) =>
    c === 'X' ? [{ x: x * STEP, y: y * STEP, size: CELL, accent: x === 4 && y === 0 }] : []
  )
)
