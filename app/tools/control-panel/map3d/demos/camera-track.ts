import type { Pose } from '../render/navigation'
import { ENTRY, type Entry } from './entries'

/** Where the camera was at a time: x, y, z of itself and of what it looked at. */
export interface CameraSpot {
  at: number
  place: Float32Array
}

export const placeOf = ({ position, target }: Pose) => Float32Array.of(...position, ...target)
export const bytesOf = (place: Float32Array) => new Uint8Array(place.buffer, place.byteOffset, place.byteLength)
export const isSamePlace = (a: Float32Array, b: Float32Array) => a.every((x, i) => x === b[i])

function poseOf(place: ArrayLike<number>): Pose {
  const [a, b, c, d, e, f] = Array.from(place)
  return { position: [a, b, c], target: [d, e, f] }
}

/** Numbers of six. Copied, as they can start anywhere in the bytes. */
export function spotsOf(entries: Entry[]): CameraSpot[] {
  return entries.filter((x) => x.kind === ENTRY.camera && x.bytes.length === 24).map((x) => ({ at: x.at, place: new Float32Array(x.bytes.slice().buffer) }))
}

/** How fast it goes through the middle one. Never past the others, so a jump to somewhere else doesn't make it swing. */
function speedAt(before: CameraSpot | undefined, spot: CameraSpot, after: CameraSpot | undefined, i: number) {
  const into = before && (spot.place[i] - before.place[i]) / Math.max(1, spot.at - before.at)
  const away = after && (after.place[i] - spot.place[i]) / Math.max(1, after.at - spot.at)
  if (into === undefined || away === undefined) return into ?? away ?? 0
  return into * away > 0 ? (2 * into * away) / (into + away) : 0
}

/** Where it was in between, along a smooth line. Null without any. */
export function poseAt(spots: CameraSpot[], time: number): Pose | null {
  if (!spots.length) return null
  let i = spots.length - 1
  while (i > 0 && spots[i].at > time) i--
  const [from, to] = [spots[i], spots[i + 1]]
  if (!to || time <= from.at) return poseOf(from.place)
  const long = Math.max(1, to.at - from.at)
  const t = Math.min(1, (time - from.at) / long)
  const [t2, t3] = [t * t, t * t * t]
  return poseOf(
    from.place.map((start, axis) => {
      const [leave, arrive] = [speedAt(spots[i - 1], from, to, axis), speedAt(from, to, spots[i + 2], axis)]
      return (2 * t3 - 3 * t2 + 1) * start + (t3 - 2 * t2 + t) * long * leave + (3 * t2 - 2 * t3) * to.place[axis] + (t3 - t2) * long * arrive
    })
  )
}
