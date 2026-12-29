import type { MeshData } from '../../../rust-files/unity/mesh'
import type { ColliderData } from '../../../rust-files/unity/scene-extract'
import { MovingSolids, type MovingThing } from './moving-solids'
import { type Contact, isBodyIn, type RayHit, type TriangleGrid, Triangles, type Zone } from './solid-triangles'

/** Prefab colliders around a point, each with the placement matrix that takes it to world space. */
export interface CollisionSource {
  collisionSources(x: number, z: number, radius: number): { matrix: ArrayLike<number>; colliders: ColliderData[] }[]
  /** Whether everything that may be solid around a place was read. */
  isSettledAt(x: number, z: number): boolean
  collisionMesh(key: string): Promise<MeshData | null>
  /** Those of a prefab by itself. */
  collidersOf(path: string): Promise<ColliderData[] | null>
}

/** Something solid that isn't a prefab: triangles in world space. */
export interface SolidMesh {
  positions: Float32Array
  indices: ArrayLike<number>
  /** What it's made of, by the game's name for it. */
  material: string
}

const IDENTITY = [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1]
/** Triangles are gathered this far around the walker, and re-gathered once it strays half as far. */
const GATHER_RADIUS = 60
const REGATHER_DISTANCE = 25
/** While things around the walker are still being read, what came in meanwhile is looked for this often (ms). */
const LOOK_WAIT = 500
/** A gather goes on without the meshes that take longer than this (ms). The next one picks them up. */
const MESH_WAIT = 1000
/** Mesh colliders not used by this many gathers are dropped from the cache. */
const MESH_KEEP_GATHERS = 4

/**
 * Prefab collision for walking: the colliders of the loaded prefabs around the walker,
 * as triangles in a grid (Unity space). Gathering runs in the background, and goes on as more is read:
 * each thing is solid as soon as it is known. Until the first gather is in, queries find nothing and
 * the walker stands on the terrain only.
 */
export class CollisionWorld {
  private grid: TriangleGrid | null = null
  /** What moves right now. */
  readonly moving: MovingSolids
  private openings: Zone[] = []
  private ladders: Zone[] = []
  private readonly gatherCenter = { x: Infinity, z: Infinity }
  private readonly known = { x: Infinity, z: Infinity }
  /** Something was still being read at the last gather. */
  private isPartial = false
  /** How many prefabs the last gather had, or -1 to gather again whatever there is. */
  private gathered = -1
  private lookAt = 0
  private gathering = false
  private gatherCount = 0
  private disposed = false
  private readonly meshCache = new Map<string, { mesh: Promise<MeshData | null>; used: number }>()

  constructor(
    private readonly source: CollisionSource,
    /** Roads and rails around a place. */
    private readonly paths: (x: number, z: number, radius: number) => Iterable<SolidMesh>,
    things: () => Iterable<MovingThing>
  ) {
    this.moving = new MovingSolids(source, things)
  }

  get ready() {
    return this.grid !== null
  }

  /** Whether what is solid around a place is known, or can't be. */
  covers(x: number, z: number) {
    return Math.hypot(x - this.known.x, z - this.known.z) < GATHER_RADIUS - 5
  }

  /** Re-gathers once the walker has moved far enough from the last gather. */
  update(x: number, z: number) {
    if (this.gathering) return
    const isNear = Math.hypot(x - this.gatherCenter.x, z - this.gatherCenter.z) < REGATHER_DISTANCE
    if (isNear && (!this.isPartial || performance.now() < this.lookAt)) {
      return
    }
    const isSettled = this.source.isSettledAt(x, z)
    if (isNear && !isSettled && this.source.collisionSources(x, z, GATHER_RADIUS).length === this.gathered) {
      this.lookAt = performance.now() + LOOK_WAIT
      return
    }
    this.gathering = true
    // Set first, so that what changes meanwhile has it look again.
    Object.assign(this.gatherCenter, { x, z })
    this.gather(x, z)
      .then((hasAll) => {
        this.isPartial = !isSettled || !hasAll
        if (!this.isPartial) Object.assign(this.known, { x, z })
      })
      // The walker then keeps to what was there before, and the next update tries again.
      .catch(() => this.invalidate())
      .finally(() => {
        this.lookAt = performance.now() + LOOK_WAIT
        this.gathering = false
      })
  }

  /** Forgets what was gathered (e.g. after new content streamed in) so the next update re-gathers. */
  invalidate() {
    this.gatherCenter.x = Infinity
  }

  private mesh(key: string) {
    let entry = this.meshCache.get(key)
    if (!entry) {
      entry = { mesh: this.source.collisionMesh(key), used: 0 }
      this.meshCache.set(key, entry)
    }
    entry.used = this.gatherCount
    return entry.mesh
  }

  /** Returns whether every mesh it needed was there in time. */
  private async gather(x: number, z: number): Promise<boolean> {
    this.gatherCount++
    const sources = this.source.collisionSources(x, z, GATHER_RADIUS)
    const meshes = new Map<string, MeshData | null>()
    const wanted = new Set<string>()
    for (const s of sources) {
      for (const c of s.colliders) {
        if (c.kind === 'mesh' && c.mesh) wanted.add(c.mesh)
      }
    }
    const reads = Promise.all([...wanted].map(async (key) => meshes.set(key, await this.mesh(key))))
    await Promise.race([reads, new Promise((r) => setTimeout(r, MESH_WAIT))])
    if (this.disposed) return false
    const hasAll = meshes.size === wanted.size
    // Without all of them it has to gather again, even if no prefab is added.
    this.gathered = hasAll ? sources.length : -1
    for (const [key, entry] of this.meshCache) {
      if (this.gatherCount - entry.used > MESH_KEEP_GATHERS) this.meshCache.delete(key)
    }

    const triangles = new Triangles({ minX: x - GATHER_RADIUS, maxX: x + GATHER_RADIUS, minZ: z - GATHER_RADIUS, maxZ: z + GATHER_RADIUS })
    for (const { matrix, colliders } of sources) if (!(await triangles.add(matrix, colliders, meshes, () => this.disposed))) return false
    for (const { positions, indices, material } of this.paths(x, z, GATHER_RADIUS)) {
      triangles.addMesh(IDENTITY, positions, indices, material)
      // Each is bent along its path right here.
      await new Promise((r) => setTimeout(r, 0))
      if (this.disposed) return false
    }
    this.grid = triangles.build()
    this.openings = triangles.openings
    this.ladders = triangles.ladders
    return hasAll
  }

  /**
   * Pushes a sphere (Unity space) out of every triangle it overlaps. Returns true if it touched any;
   * `out` gets the corrected centre, and `onContact` each push.
   */
  pushSphere(cx: number, cy: number, cz: number, r: number, out: Float64Array, onContact?: (contact: Contact) => void) {
    out[0] = cx
    out[1] = cy
    out[2] = cz
    let hit = this.grid?.push(out, r, onContact) ?? false
    for (const body of this.moving.bodies) if (body.push(out, r, onContact)) hit = true
    return hit
  }

  /** Whether a sphere (Unity space) overlaps anything solid. */
  touches(cx: number, cy: number, cz: number, r: number) {
    return !!this.grid?.touches(cx, cy, cz, r) || this.moving.bodies.some((x) => x.touches(cx, cy, cz, r))
  }

  /** The first solid surface along a ray (Unity space, unit direction), from either side, or null. */
  raycast(ox: number, oy: number, oz: number, dx: number, dy: number, dz: number, length: number): RayHit | null {
    let hit = this.grid?.raycast(ox, oy, oz, dx, dy, dz, length) ?? null
    for (const body of this.moving.bodies) hit = body.raycast(ox, oy, oz, dx, dy, dz, hit?.distance ?? length) ?? hit
    return hit
  }

  /** Whether a body standing at a point is where the ground doesn't hold it, like the way into a tunnel. */
  isInOpening(x: number, y: number, z: number, radius: number, height: number) {
    return this.openings.some((zone) => isBodyIn(zone, x, y, z, radius, height))
  }

  isAtLadder(x: number, y: number, z: number, radius: number, height: number) {
    return this.ladders.some((zone) => isBodyIn(zone, x, y, z, radius, height)) || this.moving.bodies.some((body) => body.ladders.some((zone) => isBodyIn(zone, x, y, z, radius, height)))
  }

  dispose() {
    this.disposed = true
    this.grid = null
    this.moving.dispose()
    this.meshCache.clear()
  }
}
