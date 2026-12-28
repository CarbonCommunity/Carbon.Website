import type { LiveVector } from '../../../server/live'

/** Up to this far above the ground the camera is in the middle of things (m). */
const LOW = 25
/** What it looks at counts up to this part of the radius away, or as far as it is high. */
const REACH = 0.6
const STEPS = 24
const HALVINGS = 8

/**
 * The place around which the server should send what is there, in the game's space. Close to the ground, or below it, that is where the
 * camera is. From higher up it's the place it looks at, but never so far ahead that nothing comes of what is below the camera.
 */
export function viewpointOf(eye: LiveVector, ahead: LiveVector, radius: number, groundAt: (x: number, z: number) => number): LiveVector {
  const height = eye.y - groundAt(eye.x, eye.z)
  if (height < LOW) return { x: eye.x, y: eye.y, z: eye.z }
  const most = Math.max(radius * REACH, height)
  const level = Math.hypot(ahead.x, ahead.z)
  const at = (far: number) => ({ x: eye.x + ahead.x * far, y: eye.y + ahead.y * far, z: eye.z + ahead.z * far })
  const isBelow = (far: number) => {
    const { x, y, z } = at(far)
    return y < groundAt(x, z)
  }
  // Straight down it only ends at the ground, wherever that is.
  const end = Math.min(level > 1e-3 ? most / level : Infinity, ahead.y < -1e-3 ? (height + most) / -ahead.y : Infinity)
  let [near, far] = [0, end]
  for (let i = 1; i <= STEPS; i++) {
    const next = (end * i) / STEPS
    if (isBelow(next)) {
      far = next
      for (let j = 0; j < HALVINGS; j++) {
        const middle = (near + far) / 2
        if (isBelow(middle)) far = middle
        else near = middle
      }
      break
    }
    near = next
  }
  const { x, z } = at(far)
  return { x, y: groundAt(x, z), z }
}
