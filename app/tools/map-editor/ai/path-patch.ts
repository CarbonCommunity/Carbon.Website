import type { MapDocument } from '../model/document'
import { FLOOR, HEIGHT, heightOf, type Rect, shortOf } from '../model/grids'
import type { GroundLayer } from '../render/ground-layer'
import { band, type Brush, cellsUnder, FADE_HEIGHT, FADE_SLOPE, type Limits, weightAt } from '../terrain/brush'
import type { Place } from './desk'

/** Cells along each side of the squares undo goes by. */
const TILE = 64

/** Gives what a cell is brought to, from its height, where it is, and the number its nearest place along the way stands for. */
type Change = (height: number, x: number, z: number, along: number) => number

/**
 * Changes the land along a line by exact heights, unlike a brush, which adds up where it goes over a place twice. `values` has one
 * number for each point, which goes over into the next one's between them. For inside a step.
 */
export function* shapeAlong(document: MapDocument, ground: GroundLayer, points: Place[], values: number[], brush: Brush, limits: Limits, change: Change) {
  const { land } = ground
  const { height } = document.grids
  const { res, data } = height
  const { size } = document
  const { radius } = brush
  const cell = size / (res - 1)
  const tiles = new Map<number, { far: Float32Array; along: Float32Array }>()

  /** Notes how far each cell around a piece of the line is from it. */
  function* measure(from: Place, to: Place, start: number, end: number) {
    const length = Math.hypot(to[0] - from[0], to[1] - from[1])
    // In short pieces, as the box around a long, slanted one is mostly empty.
    const count = Math.max(1, Math.ceil(length / (radius * 3)))
    for (let i = 0; i < count; i++) {
      const at = (part: number): Place => [from[0] + (to[0] - from[0]) * part, from[1] + (to[1] - from[1]) * part]
      const [ax, az] = at(i / count)
      const [bx, bz] = at((i + 1) / count)
      const rect = cellsUnder(height, size, (ax + bx) / 2, (az + bz) / 2, radius + length / count / 2)
      if (!rect) continue
      const square = (bx - ax) ** 2 + (bz - az) ** 2
      for (let cz = rect.z0; cz <= rect.z1; cz++) {
        const z = cz * cell - size / 2
        for (let cx = rect.x0; cx <= rect.x1; cx++) {
          const x = cx * cell - size / 2
          const part = square ? Math.min(1, Math.max(0, ((x - ax) * (bx - ax) + (z - az) * (bz - az)) / square)) : 0
          const far = Math.hypot(x - ax - (bx - ax) * part, z - az - (bz - az) * part) / radius
          if (far >= 1) continue
          const id = ((cz / TILE) | 0) * 1024 + ((cx / TILE) | 0)
          let tile = tiles.get(id)
          if (!tile) tiles.set(id, (tile = { far: new Float32Array(TILE * TILE).fill(1), along: new Float32Array(TILE * TILE) }))
          const k = (cz % TILE) * TILE + (cx % TILE)
          if (far >= tile.far[k]) continue
          tile.far[k] = far
          tile.along[k] = start + (end - start) * ((i + part) / count)
        }
      }
      yield
    }
  }

  if (points.length === 1) yield* measure(points[0], points[0], values[0], values[0])
  for (let i = 1; i < points.length; i++) yield* measure(points[i - 1], points[i], values[i - 1], values[i])

  /** The land as it was when the step began, as the squares next to this one may have changed already. */
  const before = (cx: number, cz: number) => heightOf(document.before('height', Math.min(res - 1, Math.max(0, cx)), Math.min(res - 1, Math.max(0, cz))))
  function allowed(cx: number, cz: number, now: number) {
    const share = band(now, limits.minHeight, limits.maxHeight, limits.fade * FADE_HEIGHT)
    if (!share || (limits.minSlope <= 0 && limits.maxSlope >= 90)) return share
    const slope = (Math.atan(Math.hypot(before(cx + 1, cz) - before(cx - 1, cz), before(cx, cz + 1) - before(cx, cz - 1)) / (2 * cell)) * 180) / Math.PI
    return share * band(slope, limits.minSlope, limits.maxSlope, limits.fade * FADE_SLOPE)
  }

  for (const [id, { far, along }] of tiles) {
    const [x0, z0] = [(id % 1024) * TILE, Math.floor(id / 1024) * TILE]
    const rect: Rect = { x0, z0, x1: Math.min(res, x0 + TILE) - 1, z1: Math.min(res, z0 + TILE) - 1 }
    document.touch('height', rect)
    for (let cz = rect.z0; cz <= rect.z1; cz++) {
      for (let cx = rect.x0; cx <= rect.x1; cx++) {
        const k = (cz - z0) * TILE + cx - x0
        if (far[k] >= 1) continue
        const i = cz * res + cx
        const now = land.heights[i]
        const weight = weightAt(brush, far[k], 0) * (limits.isOn ? allowed(cx, cz, now) : 1)
        if (!weight) continue
        const next = now + (change(now, cx * cell - size / 2, cz * cell - size / 2, along[k]) - now) * weight
        data[i] = shortOf((land.heights[i] = Math.min(FLOOR + HEIGHT, Math.max(FLOOR, next))))
      }
    }
    ground.changedLand(rect)
    yield
  }
}
