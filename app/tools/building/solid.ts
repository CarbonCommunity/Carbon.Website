import { back, type Box, boxesTouch, dot, minus, plus, rotate, type Three, times } from '../rust-files/building/space'
import type { Placed } from './built'

/** What a block is solid with, from itself. Boxes are full, meshes only have their surface. */
export interface Solid {
  boxes: Box[]
  /** Nine numbers for each triangle. */
  triangles: Float32Array
}

/** A ball, or one pulled apart along its Y axis. */
export interface Round {
  center: Three
  /** Along its axis, from its middle to where its ends start to be round. */
  way: Three
  radius: number
}

const cross = (a: Three, b: Three): Three => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]]
const AXES: Three[] = [[1, 0, 0], [0, 1, 0], [0, 0, 1]]

/** A box the way it is seen from a block. */
export const boxFrom = ({ position, rotation }: Pick<Placed, 'position' | 'rotation'>, box: Box): Box => ({ center: rotate(back(rotation), minus(box.center, position)), rotation: times(back(rotation), box.rotation), half: box.half })

export function boxHits(solid: Solid, box: Box) {
  return solid.boxes.some((x) => boxesTouch(x, box)) || someTriangle(solid, box, (a, b, c) => triangleInBox(a, b, c, box.half))
}

export function roundHits(solid: Solid, { center, way, radius }: Round) {
  const [from, to] = [minus(center, way), plus(center, way)]
  for (const box of solid.boxes) {
    const [a, b] = [from, to].map((x) => rotate(back(box.rotation), minus(x, box.center))) as [Three, Three]
    if (fromLine(a, b, (x) => Math.hypot(...x.map((v, i) => Math.max(0, Math.abs(v) - box.half[i])))) <= radius) return true
  }
  const half: Three = [Math.abs(way[0]) + radius, Math.abs(way[1]) + radius, Math.abs(way[2]) + radius]
  return someTriangle(solid, { center, rotation: [0, 0, 0, 1], half }, (a, b, c) => fromLine([-way[0], -way[1], -way[2]], way, (x) => fromTriangle(x, a, b, c)) <= radius)
}

/** Whether one of the triangles passes, given the way it is seen from the box. */
function someTriangle({ triangles }: Solid, { center, rotation }: Box, passes: (a: Three, b: Three, c: Three) => boolean) {
  const turn = back(rotation)
  const at = (i: number) => rotate(turn, [triangles[i] - center[0], triangles[i + 1] - center[1], triangles[i + 2] - center[2]])
  for (let i = 0; i < triangles.length; i += 9) if (passes(at(i), at(i + 3), at(i + 6))) return true
  return false
}

/** Whether a triangle touches a box around the middle of the world. */
function triangleInBox(a: Three, b: Three, c: Three, half: Three) {
  for (let i = 0; i < 3; i++) if (Math.min(a[i], b[i], c[i]) > half[i] || Math.max(a[i], b[i], c[i]) < -half[i]) return false
  const edges = [minus(b, a), minus(c, b), minus(a, c)]
  const isApart = (axis: Three) => {
    const [x, y, z] = [dot(a, axis), dot(b, axis), dot(c, axis)]
    const reach = half[0] * Math.abs(axis[0]) + half[1] * Math.abs(axis[1]) + half[2] * Math.abs(axis[2])
    return Math.min(x, y, z) > reach || Math.max(x, y, z) < -reach
  }
  return !isApart(cross(edges[0], edges[1])) && !edges.some((edge) => AXES.some((axis) => isApart(cross(axis, edge))))
}

/** The least of a distance along a line. It gets smaller up to one place and larger after it. */
function fromLine(a: Three, b: Three, distance: (x: Three) => number) {
  const at = (t: number): Three => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t]
  let [from, to] = [0, 1]
  for (let i = 0; i < 24 && to - from > 1e-3; i++) {
    const [left, right] = [from + (to - from) / 3, to - (to - from) / 3]
    if (distance(at(left)) < distance(at(right))) to = right
    else from = left
  }
  return distance(at((from + to) / 2))
}

function fromTriangle(x: Three, a: Three, b: Three, c: Three) {
  const up = cross(minus(b, a), minus(c, a))
  const size = Math.hypot(...up)
  const corners = [a, b, c]
  const isAbove = size > 1e-9 && corners.every((from, i) => dot(cross(minus(corners[(i + 1) % 3], from), minus(x, from)), up) >= 0)
  if (isAbove) return Math.abs(dot(minus(x, a), up)) / size
  return Math.min(...corners.map((from, i) => {
    const way = minus(corners[(i + 1) % 3], from)
    const t = Math.min(1, Math.max(0, dot(minus(x, from), way) / (dot(way, way) || 1)))
    return Math.hypot(x[0] - from[0] - way[0] * t, x[1] - from[1] - way[1] * t, x[2] - from[2] - way[2] * t)
  }))
}
