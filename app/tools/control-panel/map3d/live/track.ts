import * as THREE from 'three'
import type { LivePlace } from '../../../server/live'

/** Where something is and which way it is turned, in the game's space. */
export interface Place {
  position: THREE.Vector3
  rotation: THREE.Quaternion
}

/** For people: where they look, in degrees as the game has them. */
export interface Gaze {
  yaw: number
  pitch: number
}

interface Sample extends Gaze {
  time: number
  place: LivePlace
}

/** What was longer ago than this is forgotten (ms). Drawing is never that far behind. */
const KEEP = 1600
/** Farther than this in one step it didn't move there, it was put there (m). */
const JUMP = 60
/** So many steps without news mean that it stood still. */
const STOOD = 2.2

const turned = new THREE.Quaternion()

/** The last places of something, to draw it at any moment between them. */
export class Track {
  private readonly samples: Sample[] = []

  get newest() {
    return this.samples[this.samples.length - 1] ?? null
  }

  /** `interval` is how far apart they usually come (ms). */
  add(time: number, place: LivePlace, interval: number, { yaw, pitch }: Gaze = { yaw: 0, pitch: 0 }) {
    const { samples, newest } = this
    // The server's object is changed in place later on.
    const sample: Sample = { time, place: { position: { ...place.position }, rotation: [...place.rotation] }, yaw, pitch }
    if (newest) {
      if (time <= newest.time) return void (samples[samples.length - 1] = { ...sample, time: newest.time })
      if (distanceOf(newest.place, place) > JUMP) samples.push({ ...newest, time: time - 1 })
      // Else it would creep there from when it was last heard of.
      else if (time - newest.time > interval * STOOD) samples.push({ ...newest, time: time - interval })
    }
    samples.push(sample)
    let old = 0
    while (old < samples.length - 2 && samples[old + 1].time < time - KEEP) old++
    if (old) samples.splice(0, old)
  }

  /** It is where it was last, and never was anywhere else. */
  settle() {
    this.samples.splice(0, this.samples.length - 1)
  }

  at(time: number, out: Place) {
    const [from, to, part] = this.around(time)
    const [a, b] = [from.place.position, to.place.position]
    out.position.set(a.x + (b.x - a.x) * part, a.y + (b.y - a.y) * part, a.z + (b.z - a.z) * part)
    out.rotation.fromArray(from.place.rotation)
    if (part) out.rotation.slerp(turned.fromArray(to.place.rotation), part)
    // They come as small numbers.
    out.rotation.normalize()
    return out
  }

  gazeAt(time: number): Gaze {
    const [from, to, part] = this.around(time)
    const turn = to.yaw - from.yaw
    return { yaw: from.yaw + (turn - Math.round(turn / 360) * 360) * part, pitch: from.pitch + (to.pitch - from.pitch) * part }
  }

  private around(time: number): [from: Sample, to: Sample, part: number] {
    const { samples } = this
    let i = samples.length - 1
    while (i > 0 && samples[i].time > time) i--
    const [from, to] = [samples[i], samples[i + 1]]
    if (!to || time <= from.time) return [from, from, 0]
    return [from, to, (time - from.time) / (to.time - from.time)]
  }
}

export const distanceOf = ({ position: a }: LivePlace, { position: b }: LivePlace) => Math.hypot(a.x - b.x, a.y - b.y, a.z - b.z)

/** How alike two rotations are, 1 for the same. They come as small numbers, so they are a little shorter than 1 and even the same one twice wouldn't give 1. */
const likeness = ({ rotation: a }: LivePlace, { rotation: b }: LivePlace) => Math.abs(a.reduce((sum, x, i) => sum + x * b[i], 0)) / (Math.hypot(...a) * Math.hypot(...b) || 1)

/** More than what gets lost on the way (m, and about half a degree). */
export const isElsewhere = (a: LivePlace, b: LivePlace) => distanceOf(a, b) > 0.004 || likeness(a, b) < 0.99999
