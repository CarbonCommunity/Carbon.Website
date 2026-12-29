import * as THREE from 'three'
import type { CollisionSource } from './collision-world'
import { type Contact, type Floor, invert, multiply, type RayHit, type TriangleGrid, Triangles, type Zone } from './solid-triangles'

/** A prefab that is somewhere else every moment (Unity space). */
export interface MovingThing {
  /** The same as long as it is the same thing. */
  key: string
  path: string
  matrix: THREE.Matrix4
  /** How far any of it is from its middle (m). */
  reach: number
}

/** What a prefab is made of, around its own middle. */
interface Solid {
  grid: TriangleGrid
  ladders: Zone[]
}

/** Only what gets this close to the walker is looked at (m). */
const CLOSE = 5
/** Something that stopped is still in the way for this long, until it is among what stands still (ms). */
const LINGER = 3000
/** What wasn't close to the walker for this long is read again the next time (ms). */
const KEEP = 60_000

const IDENTITY = new THREE.Matrix4()
const there = new Float64Array(3)
const point = new THREE.Vector3()
const way = new THREE.Vector3()

/** One thing that moves. Its triangles stay as they are: what is asked of it is asked from where it is. */
export class MovingBody implements Floor {
  readonly matrix = new THREE.Matrix4()
  private readonly inverse = new THREE.Matrix4()
  private readonly turn = new THREE.Matrix4()
  private readonly move = new THREE.Matrix4()
  private scale = 1
  ladders: Zone[] = []
  seen = 0

  constructor(
    private readonly solid: Solid,
    matrix: THREE.Matrix4
  ) {
    this.place(matrix)
    this.rest()
  }

  get step() {
    return this.move.elements
  }

  place(matrix: THREE.Matrix4) {
    // Where it was before.
    this.move.copy(this.inverse)
    this.matrix.copy(matrix)
    this.inverse.copy(matrix).invert()
    this.move.premultiply(matrix)
    this.scale = matrix.getMaxScaleOnAxis() || 1
    this.turn.extractRotation(matrix)
    this.ladders = this.solid.ladders.flatMap((zone) => {
      const at = new Float64Array(16)
      multiply(matrix.elements, zone.matrix, at)
      const inverse = invert(at)
      return inverse ? [{ matrix: at, inverse }] : []
    })
  }

  /** It didn't move since the last frame. */
  rest() {
    this.move.identity()
  }

  private readonly contact: Contact = { y: 0, nx: 0, ny: 1, nz: 0, body: this }

  push(out: Float64Array, r: number, onContact?: (contact: Contact) => void) {
    const { matrix, contact } = this
    point.set(out[0], out[1], out[2]).applyMatrix4(this.inverse).toArray(there)
    const isHit = this.solid.grid.push(there, r / this.scale, (x) => {
      if (!onContact) return
      way.set(x.nx, x.ny, x.nz).transformDirection(this.turn)
      Object.assign(contact, { nx: way.x, ny: way.y, nz: way.z })
      // The surface is a radius away from the middle of the sphere, which was just put there.
      contact.y = point.fromArray(there).applyMatrix4(matrix).y - way.y * r
      onContact(contact)
    })
    if (isHit) point.fromArray(there).applyMatrix4(matrix).toArray(out)
    return isHit
  }

  touches(x: number, y: number, z: number, r: number) {
    point.set(x, y, z).applyMatrix4(this.inverse)
    return this.solid.grid.touches(point.x, point.y, point.z, r / this.scale)
  }

  raycast(ox: number, oy: number, oz: number, dx: number, dy: number, dz: number, length: number): RayHit | null {
    point.set(ox, oy, oz).applyMatrix4(this.inverse)
    way.set(dx, dy, dz).transformDirection(this.inverse)
    const hit = this.solid.grid.raycast(point.x, point.y, point.z, way.x, way.y, way.z, length / this.scale)
    if (!hit) return null
    const { x: nx, y: ny, z: nz } = way.set(hit.nx, hit.ny, hit.nz).transformDirection(this.turn)
    return { distance: hit.distance * this.scale, nx, ny, nz, material: hit.material }
  }
}

/** What is solid and moves, close to the walker: vehicles, boats and what is built on them, the arm of the excavator. */
export class MovingSolids {
  bodies: MovingBody[] = []
  private readonly known = new Map<string, MovingBody>()
  /** Null for what has nothing solid, or isn't read yet. */
  private readonly solids = new Map<string, { solid: Solid | null; used: number }>()
  private isGone = false

  constructor(
    private readonly source: CollisionSource,
    private readonly things: () => Iterable<MovingThing>
  ) {}

  /** Once a frame, for someone who is there. */
  update(x: number, y: number, z: number) {
    const now = performance.now()
    for (const { key, path, matrix, reach } of this.things()) {
      const { elements: m } = matrix
      if (Math.hypot(m[12] - x, m[13] - y, m[14] - z) > reach + CLOSE) continue
      const solid = this.solidOf(path, now)
      if (!solid) continue
      const id = `${key} ${path}`
      const body = this.known.get(id)
      if (body) body.place(matrix)
      else this.known.set(id, new MovingBody(solid, matrix))
      this.known.get(id)!.seen = now
    }
    for (const [id, body] of this.known) {
      if (body.seen === now) continue
      body.rest()
      if (now - body.seen > LINGER) this.known.delete(id)
    }
    for (const [path, { used }] of this.solids) if (now - used > KEEP) this.solids.delete(path)
    this.bodies = [...this.known.values()]
  }

  private solidOf(path: string, now: number) {
    const known = this.solids.get(path)
    if (known) {
      known.used = now
      return known.solid
    }
    this.solids.set(path, { solid: null, used: now })
    void this.read(path)
      .catch(() => null)
      .then((solid) => {
        const entry = this.solids.get(path)
        if (entry) entry.solid = solid
      })
    return null
  }

  private async read(path: string): Promise<Solid | null> {
    const colliders = await this.source.collidersOf(path)
    if (!colliders?.length) return null
    const keys = [...new Set(colliders.flatMap((x) => (x.kind === 'mesh' && x.mesh ? [x.mesh] : [])))]
    const meshes = new Map(await Promise.all(keys.map(async (key) => [key, await this.source.collisionMesh(key)] as const)))
    const triangles = new Triangles()
    if (!(await triangles.add(IDENTITY.elements, colliders, meshes, () => this.isGone))) return null
    return { grid: triangles.build(), ladders: triangles.ladders }
  }

  dispose() {
    this.isGone = true
    this.bodies = []
    this.known.clear()
    this.solids.clear()
  }
}
