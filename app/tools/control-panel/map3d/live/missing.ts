import type { LiveVector } from '../../../server/live'
import type { PlacedPrefabs } from '../render/placed-prefabs'
import { type OnMap, SAME_PLACE } from './on-map'

/** Where the feed comes from, to ask about what it says nothing of. */
export interface LiveServer {
  /** The place the server tells of. Null while it doesn't, as when a recording is played back. */
  view: () => LiveVector | null
  /** Where it has these prefabs right now. Null when it doesn't say. */
  places: (prefabIds: number[], area: { x: number; z: number; radius: number }) => Promise<{ prefabId: number; position: [number, number, number] }[] | null>
}

/** The server tells of everything this close (m), but for what is in caves and tunnels. */
const NEAR = 90
/** How often it is looked at what it didn't tell of. The first time is this long after it started, when all of it has come (ms). */
const LOOK_EVERY = 3000
/** What the server has after all isn't asked about again for this long (ms). */
const ASK_AGAIN = 60_000

/**
 * Finds what the map shows although it is gone. The map got recyclers, doors and all else without an owner from the server when it loaded, also what
 * somebody spawned there. What is taken away while nobody watches, or far from the camera, is never told of. So once the camera is close, the server
 * is asked about what should be there and isn't.
 */
export class Missing {
  /** When it was asked about each of those that turned out to be there. */
  private readonly asked = new Map<number, number>()
  private looked = performance.now()
  private isAsking = false

  constructor(
    private readonly placed: PlacedPrefabs,
    private readonly onMap: OnMap,
    private readonly server: LiveServer
  ) {}

  startOver() {
    this.looked = performance.now()
    this.asked.clear()
  }

  /** Call every frame. */
  update(now: number) {
    if (this.isAsking || now - this.looked < LOOK_EVERY) return
    this.looked = now
    const at = this.server.view()
    if (!at) return
    const keys = this.placed.spawnedNear(at.x, at.z, NEAR).filter((key) => !this.onMap.isKnown(key) && now - (this.asked.get(key) ?? -Infinity) > ASK_AGAIN)
    if (keys.length) void this.ask(keys, at, now)
  }

  private async ask(keys: number[], { x, z }: LiveVector, now: number) {
    this.isAsking = true
    for (const key of keys) this.asked.set(key, now)
    const ids = [...new Set(keys.map((key) => this.placed.spawnedIdOf(key)!))]
    const places = await this.server.places(ids, { x, z, radius: NEAR + SAME_PLACE }).catch(() => null)
    this.isAsking = false
    if (!places) return
    for (const key of keys) {
      const [kx, ky, kz] = this.placed.positionOf(key)
      const id = this.placed.spawnedIdOf(key)
      const isThere = places.some(({ prefabId, position }) => prefabId === id && Math.hypot(position[0] - kx, position[1] - ky, position[2] - kz) < SAME_PLACE)
      // It can have been told of since.
      if (!isThere && !this.onMap.isKnown(key)) this.onMap.hide(key)
    }
  }
}
