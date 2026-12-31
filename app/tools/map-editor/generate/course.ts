import type { Vec3 } from '../format/world-file'
import { T } from '../model/layers'
import { flatDistance, isLoop, NODE_GAP } from '../model/routes'
import type { Ground } from './ground'

/** How deep the sea is where a river ends, and the furthest it goes out for that. */
export const MOUTH_DEPTH = 2.5
const MOUTH_REACH = 240
/** Metres that roads and tracks stay above the rivers they cross. */
const ABOVE_RIVER = 1.5

/** What a line is tied to: the heights of its ends, and the topologies of what it crosses at the height that is there. */
export interface Ties {
  first?: number
  last?: number
  kept?: number
  /** The steepest it may be, as a part of the way. */
  steepest?: number
}

/**
 * The way of a river, on to where the sea is deep enough. One that ends on the beach would have a bank across its mouth.
 * Null where the sea stays shallow.
 */
export function outToSea(ground: Ground, line: Vec3[]): Vec3[] | null {
  const [end, before] = [line.at(-1)!, line.at(-5) ?? line[0]]
  const start = Math.atan2(end[0] - before[0], end[2] - before[2])
  let best: Vec3[] | null = null
  for (const turn of [0, -20, 20, -40, 40, -60, 60]) {
    const more: Vec3[] = []
    let [x, , z] = end
    for (let k = 1; k * NODE_GAP <= MOUTH_REACH && more.length < (best?.length ?? Infinity) - 1; k++) {
      const angle = start + ((turn * Math.PI) / 180) * Math.min(1, k / 8)
      x += Math.sin(angle) * NODE_GAP
      z += Math.cos(angle) * NODE_GAP
      more.push([x, 0, z])
      if (ground.heightAt(x, z) > -MOUTH_DEPTH) continue
      best = more
      break
    }
  }
  return best && [...line, ...best]
}

/** Heights along a line that keep to its two ends, and to monuments and rails it crosses. */
export function hang(ground: Ground, nodes: Vec3[], passes: number, { first, last, kept = T.Rail | T.Monument, steepest }: Ties = {}): Vec3[] {
  const heights = nodes.map(([x, , z]) => Math.max(1.2, ground.heightAt(x, z)))
  const end = nodes.length - 1
  const isOpen = !isLoop(nodes)
  if (isOpen) [heights[0], heights[end]] = [first ?? ground.heightAt(nodes[0][0], nodes[0][2]), last ?? ground.heightAt(nodes[end][0], nodes[end][2])]
  const isFixed = nodes.map(([x, , z], i) => (isOpen && (i === 0 || i === end)) || !!(ground.topologyAt(x, z) & kept))
  const out = evenedOut(ground, nodes, heights, passes, isFixed)
  return steepest ? gentled(out, steepest, isFixed, nodes.map(([x, , z]) => (ground.riverAt(x, z) ?? -Infinity) + ABOVE_RIVER)) : out
}

/** The least that still reaches up to all heights somewhere, if it falls off this much on the way from them. */
function sloping(heights: number[], gaps: number[], grade: number, isRing: boolean) {
  const out = heights.slice()
  const end = out.length - 1
  // Around a ring twice, as what is behind its first point counts too.
  for (let round = 0; round < (isRing ? 2 : 1); round++) {
    if (isRing) out[0] = out[end] = Math.max(out[0], out[end])
    for (let i = 1; i <= end; i++) out[i] = Math.max(out[i], out[i - 1] - gaps[i] * grade)
    if (isRing) out[0] = out[end] = Math.max(out[0], out[end])
    for (let i = end - 1; i >= 0; i--) out[i] = Math.max(out[i], out[i + 1] - gaps[i + 1] * grade)
  }
  return out
}

/** The same line, nowhere steeper than this: it cuts through what is too high, and fills up what is too low. What is fixed stays, and `least` is as low as it may go. */
function gentled(nodes: Vec3[], grade: number, isFixed: boolean[], least: number[]): Vec3[] {
  const isRing = isLoop(nodes)
  const gaps = nodes.map((x, i) => (i ? flatDistance(x, nodes[i - 1]) : 0))
  const above = (heights: number[]) => sloping(heights, gaps, grade, isRing)
  const below = (heights: number[]) => above(heights.map((x) => -x)).map((x) => -x)
  const heights = nodes.map((x) => x[1])
  const [high, low, floor] = [above(heights), below(heights), above(least)]
  const [from, to] = [above(heights.map((x, i) => (isFixed[i] ? x : -Infinity))), below(heights.map((x, i) => (isFixed[i] ? x : Infinity)))]
  return nodes.map(([x, , z], i) => {
    if (isFixed[i]) return [x, heights[i], z]
    const middle = Math.max(floor[i], (high[i] + low[i]) / 2)
    // Between two that are fixed too far apart in height there is only a steep way.
    return [x, from[i] > to[i] ? (from[i] + to[i]) / 2 : Math.min(to[i], Math.max(from[i], middle)), z]
  })
}

/** The line with these heights made smooth, above the rivers it crosses. */
export function evenedOut(ground: Ground, nodes: Vec3[], heights: number[], passes: number, isFixed: boolean[]): Vec3[] {
  const end = nodes.length - 1
  const least = nodes.map(([x, , z], i) => (isFixed[i] ? -Infinity : (ground.riverAt(x, z) ?? -Infinity) + ABOVE_RIVER))
  let now = heights.map((h, i) => Math.max(h, least[i]))
  // The last point of a loop is its first one again.
  for (let pass = 0; pass < passes; pass++) now = now.map((h, i) => (isFixed[i] ? h : Math.max(least[i], (now[i === 0 ? end - 1 : i - 1] + h * 2 + now[i === end ? 1 : i + 1]) / 4)))
  return nodes.map(([x, , z], i) => [x, now[i], z])
}

/** A line that nowhere goes somewhere only to come straight back. Unless told otherwise it is a ring. */
export function withoutSpikes(line: Vec3[], isOpen = false) {
  const out = line.slice()
  for (let i = 0; i < out.length && out.length > 8; i++) {
    if (isOpen && (i === 0 || i === out.length - 1)) continue
    const [a, b, c] = [out[(i + out.length - 1) % out.length], out[i], out[(i + 1) % out.length]]
    const [ax, az, bx, bz] = [b[0] - a[0], b[2] - a[2], c[0] - b[0], c[2] - b[2]]
    if (ax * bx + az * bz >= -0.1 * Math.hypot(ax, az) * Math.hypot(bx, bz) && Math.hypot(ax, az) > 0.5) continue
    out.splice(i, 1)
    i = Math.max(-1, i - 3)
  }
  return out
}
