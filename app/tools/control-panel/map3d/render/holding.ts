import type { HeldData, HoldPose } from '../../../rust-files/held'
import type { ClipData } from '../../../rust-files/unity/clip'
import type { Movement } from './player-motion'

/** How something is held. */
export type Hold = Pick<HeldData, 'clips' | 'spine' | 'sprint' | 'swing'> & {
  /** The bone that it hangs on. */
  prop: number
}

/** From one thing in the hands to the next (s). */
const FADE = 0.2
/** How fast someone starts to aim, and gets into another stance (part of the way in a second, like a spring). */
const AIM_RATE = 14
const STANCE_RATE = 10
/** The animator's own speeds between which arms go from one clip to the next (m/s). */
const RUN = [5.2, 5.4] as const
const RELAXED_WALK = [1.8, 2.5] as const
const RELAXED_RUN = [5.1, 5.3] as const

const between = (v: number, [from, to]: readonly [number, number]) => Math.min(1, Math.max(0, (v - from) / (to - from)))
const towards = (rate: number, dt: number) => 1 - Math.exp(-rate * dt)

/**
 * The arms of someone who holds something, on top of whatever their legs do. The game has a layer of its own for it, with
 * clips for standing, running and aiming that each item brings along.
 */
export class Holding {
  /** How the upper spine is turned next to where they look, and how much of that there is now. */
  spine: Hold['spine'] = null
  spineShare = 0
  private hold: Hold | null = null
  private readonly moved: Uint8Array
  /** What was seen last, and what is faded from. */
  private readonly last: { rotations: Float32Array; positions: Float32Array }
  private readonly before: { rotations: Float32Array; positions: Float32Array; spineShare: number }
  private readonly rotations: Float32Array
  private readonly positions: Float32Array
  private readonly weights: Record<HoldPose, number> = { idle: 0, run: 0, aim: 0, crouch: 0, crouchAim: 0, relax: 0, relaxMove: 0 }
  /** From 0 to 1. */
  private fade = 1
  private aiming = 0
  private ducked = 0
  private relaxed = 0
  private time = 0
  private isNew = true

  constructor(count: number) {
    const all = () => ({ rotations: new Float32Array(count * 4), positions: new Float32Array(count * 3) })
    this.moved = new Uint8Array(count)
    this.last = all()
    this.before = { ...all(), spineShare: 0 }
    ;({ rotations: this.rotations, positions: this.positions } = all())
  }

  get isFading() {
    return this.fade < 1
  }

  take(hold: Hold | null, isAtOnce: boolean) {
    if (hold === this.hold) return
    this.hold = hold
    if (hold?.spine) this.spine = hold.spine
    // Whoever takes something runs or stands already.
    this.time = 0
    for (const clip of Object.values(hold?.clips ?? {})) for (const { path } of clip.tracks) this.moved[path] = 1
    if (isAtOnce || this.isNew) this.fade = 1
    else {
      this.fade = 0
      this.before.rotations.set(this.last.rotations)
      this.before.positions.set(this.last.positions)
      this.before.spineShare = this.spineShare
    }
  }

  /** They were put somewhere else: nothing fades there. */
  startOver() {
    this.fade = 1
    this.isNew = true
  }

  /** `amount`: less than 1 while the arms have something else to do, like swimming. */
  apply(dt: number, { isAiming, isRelaxed, isDucking }: Movement, speed: number, amount: number, rotations: Float32Array, positions: Float32Array) {
    const { hold } = this
    this.time += dt
    this.fade = Math.min(1, this.fade + dt / FADE)
    this.aiming += ((isAiming ? 1 : 0) - this.aiming) * (this.isNew ? 1 : towards(AIM_RATE, dt))
    this.ducked += ((isDucking ? 1 : 0) - this.ducked) * (this.isNew ? 1 : towards(STANCE_RATE, dt))
    this.relaxed += ((isRelaxed ? 1 : 0) - this.relaxed) * (this.isNew ? 1 : towards(STANCE_RATE, dt))
    if (hold) this.sample(hold, speed)
    const fade = this.fade * this.fade * (3 - 2 * this.fade)
    const steady = hold?.swing ? amount * (1 - hold.swing.part * Math.min(1, speed / hold.swing.speed)) : amount
    for (let bone = 0; bone < this.moved.length; bone++) {
      if (!this.moved[bone]) continue
      if (hold) {
        // What they hold never moves within the hand.
        const part = bone === hold.prop ? amount : steady
        mix(rotations, this.rotations, bone * 4, 4, part)
        mix(positions, this.positions, bone * 3, 3, part)
      }
      if (fade < 1) {
        mix(rotations, this.before.rotations, bone * 4, 4, 1 - fade)
        mix(positions, this.before.positions, bone * 3, 3, 1 - fade)
      }
      for (let i = bone * 4; i < bone * 4 + 4; i++) this.last.rotations[i] = rotations[i]
      for (let i = bone * 3; i < bone * 3 + 3; i++) this.last.positions[i] = positions[i]
    }
    this.spineShare = (hold?.spine ? amount : 0) * fade + this.before.spineShare * (1 - fade)
    this.isNew = false
  }

  /** The game's own tree of clips: by stance, by aiming, and by speed. */
  private sample({ clips, sprint }: Hold, speed: number) {
    const { weights, aiming, ducked, relaxed } = this
    const upright = (1 - relaxed) * (1 - ducked)
    const run = between(speed, RUN)
    const isWalking = between(speed, RELAXED_WALK)
    const isRunning = between(speed, RELAXED_RUN)
    weights.idle = upright * (1 - aiming) * (1 - run)
    weights.aim = upright * aiming
    weights.crouch = (1 - relaxed) * ducked * (1 - aiming)
    weights.crouchAim = ((1 - relaxed) * ducked + relaxed) * aiming
    weights.relax = relaxed * (1 - aiming) * (1 - isWalking)
    weights.relaxMove = relaxed * (1 - aiming) * isWalking * (1 - isRunning)
    weights.run = upright * (1 - aiming) * run + relaxed * (1 - aiming) * isRunning
    this.rotations.fill(0)
    this.positions.fill(0)
    for (const pose in weights) {
      const weight = weights[pose as HoldPose]
      const clip = clips[pose as HoldPose]
      if (clip && weight > 0.001) this.add(clip, weight)
    }
    const part = sprint ? between(speed, sprint.speeds) * (1 - aiming) : 0
    if (!sprint || part < 0.001) return
    for (const { path, kind } of sprint.clip.tracks) {
      const [values, size] = kind === 'rotation' ? [this.rotations, 4] : [this.positions, 3]
      for (let i = path * size; i < path * size + size; i++) values[i] *= 1 - part
    }
    this.add(sprint.clip, part)
  }

  private add({ tracks, samples, duration }: ClipData, weight: number) {
    const at = ((this.time / Math.max(0.05, duration)) % 1) * (samples - 1)
    const first = Math.max(0, Math.min(Math.floor(at), samples - 2))
    const next = samples > 1 ? at - first : 0
    for (const { path, kind, values } of tracks) {
      const isRotation = kind === 'rotation'
      const size = isRotation ? 4 : 3
      const out = isRotation ? this.rotations : this.positions
      const to = path * size
      const from = first * size
      const then = samples > 1 ? from + size : from
      // A rotation and its opposite are the same, but only those on one side can be added up.
      const inner = isRotation && dot(values, from, values, then) < 0 ? -1 : 1
      const outer = isRotation && dot(values, from, out, to) < 0 ? -1 : 1
      for (let i = 0; i < size; i++) out[to + i] += (values[from + i] * (1 - next) + values[then + i] * next * inner) * outer * weight
    }
  }
}

const dot = (a: Float32Array, i: number, b: Float32Array, j: number) => a[i] * b[j] + a[i + 1] * b[j + 1] + a[i + 2] * b[j + 2] + a[i + 3] * b[j + 3]

/** Brings one value closer to another. What nothing was added up for stays as it is. */
function mix(to: Float32Array, from: Float32Array, at: number, size: number, part: number) {
  let length = 0
  for (let i = at; i < at + size; i++) length += from[i] * from[i]
  if (!length || !part) return
  if (size === 3) {
    for (let i = at; i < at + 3; i++) to[i] += (from[i] - to[i]) * part
    return
  }
  const scale = (dot(from, at, to, at) < 0 ? -1 : 1) / Math.sqrt(length)
  let sum = 0
  for (let i = at; i < at + 4; i++) {
    to[i] += (from[i] * scale - to[i]) * part
    sum += to[i] * to[i]
  }
  const whole = Math.sqrt(sum) || 1
  for (let i = at; i < at + 4; i++) to[i] /= whole
}
