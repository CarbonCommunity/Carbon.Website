import type { Vec3 } from '../format/world-file'
import type { CameraView, Scene } from './showcase'

/** What the camera does at a keyframe, as numbers that can be blended: its place, where it looks (radians), how far that is and its angle, both as logarithms, and how it leans (radians). */
type Pose = [x: number, y: number, z: number, yaw: number, pitch: number, far: number, fov: number, roll: number]

const TURN = Math.PI * 2
/** The part of a scene it takes to get going, and to stop. */
const RAMP = 0.3

function poseOf({ position, target, fov, roll }: CameraView): Pose {
  const [x, y, z] = target.map((v, i) => v - position[i])
  const far = Math.max(0.01, Math.hypot(x, y, z))
  return [...position, Math.atan2(x, z), Math.asin(Math.max(-1, Math.min(1, y / far))), Math.log(far), Math.log(fov), (roll * Math.PI) / 180]
}

function viewOf([x, y, z, yaw, pitch, far, fov, roll]: Pose): CameraView {
  const away = Math.exp(far)
  const flat = Math.cos(pitch) * away
  return { position: [x, y, z], target: [x + Math.sin(yaw) * flat, y + Math.sin(pitch) * away, z + Math.cos(yaw) * flat], fov: Math.exp(fov), roll: (roll * 180) / Math.PI }
}

/** How much of a move it is from one to the other: how far it goes for what it looks at, and how far it turns. */
function moveOf(a: Pose, b: Pose) {
  const way = Math.hypot(b[0] - a[0], b[1] - a[1], b[2] - a[2]) / Math.exp((a[5] + b[5]) / 2)
  return way + Math.hypot((b[3] - a[3]) * Math.cos((a[4] + b[4]) / 2), b[4] - a[4]) + Math.abs(b[6] - a[6]) + Math.abs(b[7] - a[7])
}

/** Gets going evenly, keeps its speed, and stops the same way. */
function eased(t: number) {
  const speed = 1 / (1 - RAMP)
  if (t < RAMP) return (speed * t * t) / (2 * RAMP)
  if (t > 1 - RAMP) return 1 - (speed * (1 - t) * (1 - t)) / (2 * RAMP)
  return speed * (t - RAMP / 2)
}

/** The camera's way through all keyframes of a scene. It gives the view at a part of its time, from 0 to 1. */
export function pathOf({ keys, isEased }: Pick<Scene, 'keys' | 'isEased'>): (part: number) => CameraView {
  const poses = keys.map(poseOf)
  // The short way around.
  for (let i = 1; i < poses.length; i++) poses[i][3] -= Math.round((poses[i][3] - poses[i - 1][3]) / TURN) * TURN
  const moves = poses.slice(1).map((x, i) => moveOf(poses[i], x))
  const all = moves.reduce((sum, x) => sum + x, 0)
  if (all < 1e-6) return () => keys[0]
  // It keeps about the same speed all the way. Two that are almost the same still get a moment.
  const least = (all / moves.length) * 0.1
  const at = [0]
  for (const move of moves) at.push(at.at(-1)! + Math.max(least, move))
  const end = at.at(-1)!
  /** The slope at each keyframe: of the parabola through it and the two around it, so the speed doesn't jump there. */
  const slopes = poses.map((pose, i) => pose.map((value, k) => {
    const before = i ? (value - poses[i - 1][k]) / (at[i] - at[i - 1]) : null
    const after = i < poses.length - 1 ? (poses[i + 1][k] - value) / (at[i + 1] - at[i]) : null
    if (before === null || after === null) return before ?? after!
    const [a, b] = [at[i] - at[i - 1], at[i + 1] - at[i]]
    return (before * b + after * a) / (a + b)
  }))
  return (part) => {
    const t = Math.min(1, Math.max(0, part))
    const along = (isEased ? eased(t) : t) * end
    let i = 0
    while (i < moves.length - 1 && along > at[i + 1]) i++
    const width = at[i + 1] - at[i]
    const u = Math.min(1, (along - at[i]) / width)
    const [u2, u3] = [u * u, u * u * u]
    const [a, b] = [poses[i], poses[i + 1]]
    return viewOf(a.map((value, k) => value * (2 * u3 - 3 * u2 + 1) + slopes[i][k] * width * (u3 - 2 * u2 + u) + b[k] * (3 * u2 - 2 * u3) + slopes[i + 1][k] * width * (u3 - u2)) as Pose)
  }
}

export type Move = 'in' | 'out' | 'around' | 'pan' | 'rise'
export const MOVES: { id: Move; name: string; about: string }[] = [
  { id: 'in', name: 'Fly in', about: 'Comes closer and ends at this view' },
  { id: 'out', name: 'Pull back', about: 'Starts at this view, and more and more of the map shows' },
  { id: 'around', name: 'Go around', about: 'A quarter circle around what is in the middle' },
  { id: 'pan', name: 'Pan', about: 'Stands still and turns from left to right' },
  { id: 'rise', name: 'Rise', about: 'Goes up from closer to the ground to this view' },
]

/** Keyframes for a move that has to do with what is in view right now. `heightAt`: of the ground or the sea. */
export function keysOf(move: Move, view: CameraView, heightAt: (x: number, z: number) => number): CameraView[] {
  const { position, fov, roll } = view
  const way = view.target.map((x, i) => x - position[i])
  const length = Math.hypot(...way) || 1
  // Into the sky, there is no telling how far away it looks.
  const far = Math.min(1500, Math.max(8, length))
  const target = position.map((x, i) => x + (way[i] / length) * far) as Vec3
  /** Never into the ground, nor right above it unless it is there already. */
  const above = ([x, y, z]: Vec3): Vec3 => [x, Math.max(y, heightAt(x, z) + Math.min(3, Math.max(1, position[1] - heightAt(position[0], position[2])))), z]
  const from = (at: Vec3, to = target): CameraView => ({ position: above(at), target: to, fov, roll })
  const turned = (angle: number, [x, y, z]: Vec3, [cx, , cz]: Vec3): Vec3 => {
    const [dx, dz] = [x - cx, z - cz]
    return [cx + dx * Math.cos(angle) + dz * Math.sin(angle), y, cz - dx * Math.sin(angle) + dz * Math.cos(angle)]
  }
  const away = (part: number, up: number): Vec3 => position.map((x, i) => x - (target[i] - x) * part + (i === 1 ? far * up : 0)) as Vec3
  const here = from(position)
  if (move === 'in') return [from(away(0.55, 0.12)), here]
  if (move === 'out') return [here, from(away(0.9, 0.3))]
  if (move === 'pan') return [-1, 1].map((side) => ({ position, target: turned(side * 0.35, target, position), fov, roll }))
  if (move === 'rise') return [from([position[0], position[1] - Math.max(4, Math.min(far * 0.45, (position[1] - heightAt(position[0], position[2])) * 0.75)), position[2]]), here]
  return [-1, -0.5, 0, 0.5, 1].map((part) => from(turned((part * Math.PI) / 4, position, target)))
}
