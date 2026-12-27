import type { Pose } from '../render/navigation'
import type { Vec3 } from './map-data'

/** Something of the map below the ground, by the path of its prefab. */
export interface BuriedPrefab {
  path: string
  position: Vec3
  /** Degrees, clockwise from above. */
  yaw: number
}

/** A way through a tunnel or corridor, on the height of its floor. */
export interface Passage {
  kind: 'tunnel' | 'corridor'
  points: Vec3[]
}

/** A room of an underwater lab, from above. */
export interface LabRoom {
  position: Vec3
  yaw: number
  /** Metres. */
  width: number
  length: number
}

export interface Underground {
  passages: Passage[]
  rooms: LabRoom[]
  /** Platforms of the train stations. */
  stations: { position: Vec3; /** The tracks go from east to west. */ isAcross: boolean }[]
  /** Stairwells up to the surface, each at its top. */
  exits: Vec3[]
  places: { label: string; position: Vec3 }[]
}

/** A place to stand below the ground, and which way the tunnel goes from there. */
export interface UndergroundSpot {
  position: Vec3
  ahead: Vec3
  what: string
  /** From where it was asked for (m). */
  distance: number
}

/** From the middle of one tunnel piece to the edge of the next (m). They are all in one grid. */
const HALF = 108
/** The lab's rooms are one lab when they are this close together (m). */
const SAME_LAB = 200
/** Eyes above the floor of each (m). */
const EYES = { tunnel: 3, corridor: 0.4, room: 0.4 }
/** Curves are drawn in this many straight pieces. */
const BENDS = 8

const SIDES: Record<string, [x: number, z: number]> = { n: [0, 1], e: [1, 0], s: [0, -1], w: [-1, 0] }

/**
 * To which sides a tunnel piece is open, as its name says. A junction named after a side is a T: it goes on to that side,
 * and to both sides across it.
 */
function openings(kind: string, rest: string) {
  const side = /(?:^|-)([nesw]{1,2})(?=-|$)/.exec(rest)?.[1] ?? ''
  if (kind !== 'intersection') return side
  if (!side) return 'nesw'
  return side + (/[ns]/.test(side) ? 'ew' : 'ns')
}

const turned = (x: number, z: number, yaw: number): [number, number] => {
  const [sin, cos] = [Math.sin((yaw * Math.PI) / 180), Math.cos((yaw * Math.PI) / 180)]
  return [x * cos + z * sin, z * cos - x * sin]
}

/** Works out the train tunnels and underwater labs from what a map has placed. Null when it has neither. */
export function undergroundOf(prefabs: Iterable<BuriedPrefab>): Underground | null {
  const passages: Passage[] = []
  const rooms: LabRoom[] = []
  const stations: Underground['stations'] = []
  const stairs = new Map<string, Vec3>()
  for (const { path, position, yaw } of prefabs) {
    const [x, y, z] = position
    const at = (dx: number, dz: number): Vec3 => [x + dx, y, z + dz]
    const tunnel = /\/tunnel(?:-station|-upwards)?\/(straight|curve|intersection|station)-?([^/]*)\.prefab$/i.exec(path)
    if (tunnel) {
      const [kind, open] = [tunnel[1].toLowerCase(), openings(tunnel[1].toLowerCase(), tunnel[2].toLowerCase())]
      const ends = [...open].map((side) => SIDES[side])
      if (kind === 'station') stations.push({ position, isAcross: open.includes('e') })
      if (kind === 'curve' && ends.length === 2) {
        // A quarter of a circle around the corner between the two sides.
        const [[ax, az], [bx, bz]] = ends
        passages.push({
          kind: 'tunnel',
          points: Array.from({ length: BENDS + 1 }, (_, i) => {
            const angle = (i / BENDS) * (Math.PI / 2)
            const [a, b] = [1 - Math.sin(angle), 1 - Math.cos(angle)]
            return at((ax * a + bx * b) * HALF, (az * a + bz * b) * HALF)
          }),
        })
      } else if (kind === 'intersection') for (const [dx, dz] of ends) passages.push({ kind: 'tunnel', points: [position, at(dx * HALF, dz * HALF)] })
      else if (ends.length === 2) passages.push({ kind: 'tunnel', points: ends.map(([dx, dz]) => at(dx * HALF, dz * HALF)) })
      continue
    }
    const link = /\/tunnel-link\/link-(straight|corner|stairwell)[^/]*?(?:-(\d+)m)?\.prefab$/i.exec(path)
    if (link) {
      if (link[1].toLowerCase() === 'stairwell') {
        const key = `${Math.round(x)} ${Math.round(z)}`
        if ((stairs.get(key)?.[1] ?? -Infinity) < y) stairs.set(key, position)
      } else {
        const half = Number(link[2] ?? 3) / 2
        const [dx, dz] = turned(0, half, yaw)
        passages.push({ kind: 'corridor', points: [at(-dx, -dz), at(dx, dz)] })
      }
      continue
    }
    const room = /\/underwater-lab-(?:segment|base)\/(?:module_(\d+)x(\d+)|tube_(?:corner_)?(\d+))[^/]*\.prefab$/i.exec(path)
    if (room) {
      const [width, length] = room[1] ? [Number(room[1]) / 100, Number(room[2]) / 100] : [3, Number(room[3]) < 100 ? 3 : Number(room[3]) / 100]
      rooms.push({ position, yaw, width, length })
    }
  }
  if (!passages.length && !rooms.length) return null

  const labs: LabRoom[][] = []
  for (const room of rooms) {
    const lab = labs.find((x) => Math.hypot(x[0].position[0] - room.position[0], x[0].position[2] - room.position[2]) < SAME_LAB)
    if (lab) lab.push(room)
    else labs.push([room])
  }
  const middle = (list: LabRoom[]) => [0, 1, 2].map((k) => list.reduce((sum, x) => sum + x.position[k], 0) / list.length) as Vec3
  const places = [...stations.map(({ position }) => ({ label: 'Train station', position })), ...labs.map((x) => ({ label: 'Underwater lab', position: middle(x) }))]
  return { passages, rooms, stations, exits: [...stairs.values()], places }
}

/** In a tunnel or room (Unity space), looking along it. */
export function poseInside([x, y, z]: Vec3, ahead: Vec3): Pose {
  return { position: [x, y, -z], target: [x + ahead[0] * 20, y + ahead[1] * 20, -(z + ahead[2] * 20)] }
}

/** The nearest place in a tunnel or lab. */
export function nearestUnderground({ passages, rooms }: Underground, x: number, z: number): UndergroundSpot | null {
  let best: UndergroundSpot | null = null
  for (const { kind, points } of passages) {
    for (let i = 1; i < points.length; i++) {
      const [a, b] = [points[i - 1], points[i]]
      const [dx, dz] = [b[0] - a[0], b[2] - a[2]]
      const length = Math.hypot(dx, dz)
      const part = Math.min(1, Math.max(0, ((x - a[0]) * dx + (z - a[2]) * dz) / length ** 2))
      const at: Vec3 = [a[0] + dx * part, a[1] + EYES[kind], a[2] + dz * part]
      const distance = Math.hypot(at[0] - x, at[2] - z)
      if (best && best.distance <= distance) continue
      // To where there is more of it to see.
      const way = part > 0.5 ? -1 : 1
      best = { position: at, ahead: [(dx / length) * way, 0, (dz / length) * way], what: kind === 'tunnel' ? 'Train tunnel' : 'Way to the train tunnels', distance }
    }
  }
  for (const { position, yaw, width, length } of rooms) {
    // Inside a room is as near as it gets.
    const [side, along] = turned(x - position[0], z - position[2], -yaw)
    const distance = Math.hypot(Math.max(0, Math.abs(side) - width / 2), Math.max(0, Math.abs(along) - length / 2))
    if (best && best.distance <= distance) continue
    const [dx, dz] = turned(0, 1, yaw)
    best = { position: [position[0], position[1] + EYES.room, position[2]], ahead: [dx, 0, dz], what: 'Underwater lab', distance }
  }
  return best
}
