export type Three = [x: number, y: number, z: number]
export type Turn = [x: number, y: number, z: number, w: number]

export const STRAIGHT: Turn = [0, 0, 0, 1]
const RAD = Math.PI / 180

export const plus = (a: Three, b: Three): Three => [a[0] + b[0], a[1] + b[1], a[2] + b[2]]
export const minus = (a: Three, b: Three): Three => [a[0] - b[0], a[1] - b[1], a[2] - b[2]]
export const dot = (a: Three, b: Three) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2]
export const apart = (a: Three, b: Three) => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2])

/** A vector turned by a quaternion. */
export function rotate([x, y, z, w]: Turn, [a, b, c]: Three): Three {
  const [i, j, k] = [2 * (y * c - z * b), 2 * (z * a - x * c), 2 * (x * b - y * a)]
  return [a + w * i + y * k - z * j, b + w * j + z * i - x * k, c + w * k + x * j - y * i]
}

/** The second turn, then the first. */
export const times = ([a, b, c, d]: Turn, [x, y, z, w]: Turn): Turn => [d * x + a * w + b * z - c * y, d * y - a * z + b * w + c * x, d * z + a * y - b * x + c * w, d * w - a * x - b * y - c * z]
export const back = ([x, y, z, w]: Turn): Turn => [-x, -y, -z, w]
/** Around the Y axis. */
export const around = (degrees: number): Turn => [0, Math.sin((degrees * RAD) / 2), 0, Math.cos((degrees * RAD) / 2)]

/** Degrees from one direction to another, both of length 1. */
export const between = (a: Three, b: Three) => Math.acos(Math.min(1, Math.max(-1, dot(a, b)))) / RAD
/** The same with the sign it has seen from above: more than 0 is to the right. */
export const betweenSigned = (a: Three, b: Three) => between(a, b) * (a[2] * b[0] - a[0] * b[2] < 0 ? -1 : 1)

export interface Box {
  center: Three
  rotation: Turn
  /** Half of each side. */
  half: Three
}

const AXES: Three[] = [[1, 0, 0], [0, 1, 0], [0, 0, 1]]

/** Whether two boxes touch, however they are turned. */
export function boxesTouch(a: Box, b: Box) {
  const way = minus(b.center, a.center)
  const own = AXES.map((x) => rotate(a.rotation, x))
  const other = AXES.map((x) => rotate(b.rotation, x))
  const isApart = (axis: Three) => {
    const reach = (box: Box, axes: Three[]) => axes.reduce((sum, x, i) => sum + Math.abs(dot(x, axis)) * box.half[i], 0)
    return Math.abs(dot(way, axis)) > reach(a, own) + reach(b, other) + 1e-6
  }
  if (own.some(isApart) || other.some(isApart)) return false
  // Between two edges.
  for (const x of own) {
    for (const y of other) {
      const cross: Three = [x[1] * y[2] - x[2] * y[1], x[2] * y[0] - x[0] * y[2], x[0] * y[1] - x[1] * y[0]]
      if (dot(cross, cross) > 1e-6 && isApart(cross)) return false
    }
  }
  return true
}
