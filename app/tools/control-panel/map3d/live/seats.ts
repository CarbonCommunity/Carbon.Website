import * as THREE from 'three'
import type { AssetClient } from '../../../rust-files/client'
import { GALLOPING, type Mount, RIDING, SEATED } from '../../../rust-files/mounts'
import type { LivePlace } from '../../../server/live'
import type { Rest } from '../render/player-motion'
import type { LiveEntity } from './live-feed'
import type { Place } from './track'

/** Where someone sits, and how. */
export interface Sitting {
  position: THREE.Vector3
  /** The way the seat faces, and is tilted. */
  rotation: THREE.Quaternion
  rests: Rest
}

/** Someone this close to where a seat has its rider sits on it (m). */
const ON_SEAT = 0.15
/** How they sit where the game's files don't say it. */
export const ANYHOW = 7
/** A horse begins to gallop at the first speed, and does nothing else from the second one on (m/s). The game goes by how it is ridden, which isn't known. */
const GALLOP = [6, 9] as const

/** What people can get on, out of the game's files. */
export class Seats {
  private readonly known = new Map<string, Mount | null>()
  private client: AssetClient | null = null

  /** `onKnown`: how people sit on something turned out. */
  constructor(private readonly onKnown: () => void) {}

  setFiles(client: AssetClient | null) {
    this.client = client
    this.known.clear()
  }

  /** What someone is on if they sit on it, and not just stand there. The server doesn't say that they do of NPCs. */
  of(person: LiveEntity, parent: LiveEntity | undefined, isMounted: boolean): Mount | null {
    const mount = parent ? this.read(parent.look.path) : null
    if (isMounted) return mount ?? { pose: ANYHOW, position: [0, 0, 0], rotation: [0, 0, 0, 1], canHold: true }
    return mount && isAt(mount, person.parent!.place) ? mount : null
  }

  private read(path: string) {
    const known = this.known.get(path)
    if (known !== undefined || !this.client) return known ?? null
    this.known.set(path, null)
    const { client } = this
    void client.mount(path).catch(() => null).then((mount) => {
      if (client !== this.client || !mount) return
      this.known.set(path, mount)
      this.onKnown()
    })
    return null
  }
}

const isAt = ({ position: [x, y, z] }: Mount, { position }: LivePlace) => Math.hypot(position.x - x, position.y - y, position.z - z) < ON_SEAT

const own = new THREE.Quaternion()

/** `on` is where the seat is now, `local` where they are on it, and `speed` how fast it goes (m/s). */
export function sit({ pose, rotation }: Mount, on: Place, local: LivePlace, speed: number): Sitting {
  const { x, y, z } = local.position
  const clip = SEATED[pose] ?? SEATED[ANYHOW]
  const gallop = pose === RIDING ? THREE.MathUtils.clamp((speed - GALLOP[0]) / (GALLOP[1] - GALLOP[0]), 0, 1) : 0
  return {
    position: new THREE.Vector3(x, y, z).applyQuaternion(on.rotation).add(on.position),
    // NPCs are turned to where they aim, but their legs stay in the seat.
    rotation: on.rotation.clone().multiply(own.fromArray(rotation)),
    rests: { clips: gallop ? [[clip, 1 - gallop], [GALLOPING, gallop]] : [[clip, 1]], isSeated: true, isTurning: clip.endsWith('_360') },
  }
}

const way = new THREE.Vector3()

/** Where someone looks as seen from their seat, in radians like the rest of a body has it. */
export function lookFrom(seat: THREE.Quaternion, yaw: number, pitch: number) {
  way.set(Math.sin(yaw) * Math.cos(pitch), Math.sin(pitch), Math.cos(yaw) * Math.cos(pitch)).applyQuaternion(own.copy(seat).invert())
  return { yaw: Math.atan2(way.x, way.z), pitch: Math.asin(THREE.MathUtils.clamp(way.y, -1, 1)) }
}
