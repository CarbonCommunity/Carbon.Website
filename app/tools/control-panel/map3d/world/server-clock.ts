import * as THREE from 'three'
import type { MapTime, Vec3 } from './map-data'

/** More than this off from what was expected, and someone set the time (hours). */
const JUMP = 0.5
/** How fast the time goes can't be told from two answers this far apart (ms). */
const LONGEST = 60_000
const SHORTEST = 1000
/** Less than this between two answers says too little about which way the sun goes, and more is not the same way anymore (hours). */
const LEAST_TURN = 0.002
const MOST_TURN = 3

/** Which way something in the sky goes, and how far in an hour (radians). */
interface Turn {
  axis: THREE.Vector3
  angle: number
}

const from = new THREE.Vector3()
const to = new THREE.Vector3()

/** The shortest way from one hour to another, over midnight as well. */
const between = (a: number, b: number) => ((((b - a + 12) % 24) + 24) % 24) - 12

function turnOf(a: Vec3, b: Vec3, hours: number): Turn | null {
  const angle = from.fromArray(a).angleTo(to.fromArray(b))
  const axis = new THREE.Vector3().crossVectors(from, to)
  return axis.lengthSq() > 0 && Number.isFinite(angle) ? { axis: axis.normalize(), angle: angle / hours } : null
}

const turned = (direction: Vec3, turn: Turn | null, hours: number): Vec3 =>
  turn ? (new THREE.Vector3().fromArray(direction).applyAxisAngle(turn.axis, turn.angle * hours).toArray() as Vec3) : direction

/**
 * The server's time between its answers. It doesn't tell how fast its time goes, which plugins and convars change and which is
 * not the same by night, but two answers do. When it has its time stand still, they are the same.
 */
export class ServerClock {
  private last: { time: MapTime; at: number } | null = null
  /** Hours in a millisecond. Null until it's known. */
  private rate: number | null = null
  private sun: Turn | null = null
  private moon: Turn | null = null

  /** `at` is when it came (ms). True when another answer soon would tell how fast the time goes. */
  take(time: MapTime, at: number) {
    const { last, rate } = this
    this.last = { time, at }
    if (!last) return true
    const passed = at - last.at
    const hours = between(last.time.hour, time.hour)
    const isSet = rate !== null && Math.abs(hours - rate * passed) > JUMP
    if (isSet || hours < 0 || passed > LONGEST) {
      // The next answer tells how it goes on from here.
      this.rate = null
      return true
    }
    if (passed < SHORTEST) return rate === null
    this.rate = hours / passed
    if (hours > LEAST_TURN && hours < MOST_TURN) {
      this.sun = turnOf(last.time.sunDirection, time.sunDirection, hours)
      this.moon = turnOf(last.time.moonDirection, time.moonDirection, hours)
    }
    return false
  }

  /** What time it is now, as far as anyone knows. */
  now(at: number): Pick<MapTime, 'hour' | 'sunDirection' | 'moonDirection'> | null {
    const { last } = this
    if (!last) return null
    const hours = Math.max(0, at - last.at) * (this.rate ?? 0)
    return {
      hour: (last.time.hour + hours) % 24,
      sunDirection: turned(last.time.sunDirection, this.sun, hours),
      moonDirection: turned(last.time.moonDirection, this.moon, hours),
    }
  }
}
