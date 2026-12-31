import * as THREE from 'three'
import type { LiveKind } from '../../../server/live'
import type { MovingShadows } from '../render/moving-shadows'
import type { MovingThing } from '../render/moving-solids'
import type { MovingEffect } from '../render/effect-layer'
import type { HeldShape, Shapes } from '../render/shapes'
import { splitState } from '../../../rust-files/entity-state'
import { splitSkin } from '../../../rust-files/skin'
import type { Piece } from './block-parts'
import { type LiveBoxes, matrixOf } from './boxes'
import { boxAt, colorOf, isUnseen, lieDown, reachOf } from './kinds'
import type { LiveEntity } from './live-feed'
import type { Poses } from './poses'

/** Room for so many copies of a prefab, and for more once those are used up. */
const ROOMS = [2, 8, 32, 60, 240, 1000]
/** Copies of what isn't there anymore are kept this long, for the next one (ms). */
const KEEP = 20_000
/** What moves farther away than this (m) can wait for the next frame, should there be fewer of them. */
const NEAR = 220
/** Shadows of so many follow, of those that look largest, up to this far (m). */
const MOST_SHADOWS = 12
const SHADOW_RANGE = 140
const SHADOW_LEAST = 0.4
const SHADOWS_EVERY = 300
/** These are in the way of people while they move. */
const SOLID: ReadonlySet<LiveKind> = new Set(['vehicle', 'building', 'deployed', 'loot', 'resource', 'other'])

interface Mover {
  entity: LiveEntity
  /** One for each model it is made of. Without the game's files there are none. */
  seats: Seat[]
  /** What it was made of before, which shows until there is all of that. */
  before: Seat[]
  at: THREE.Matrix4
  reach: number
  /** The moment it was last drawn at. Null when it has to be put somewhere anew. */
  drawn: number | null
  isShown: boolean
  shadow: THREE.Group | null
}

interface Seat {
  mover: Mover
  piece: Piece
  pool: Pool
  /** Its copy, or -1 while there is none. */
  slot: number
}

interface Pool {
  path: string
  shape: HeldShape | null
  room: number
  free: number[]
  members: Set<Seat>
  casters: { mesh: THREE.InstancedMesh; matrix: THREE.Matrix4 }[]
  isLoading: boolean
  isMissing: boolean
  emptySince: number
}

const NOTHING = new THREE.Matrix4().makeScale(0, 0, 0)
const box = new THREE.Matrix4()
const part = new THREE.Matrix4()
const position = new THREE.Vector3()
const rotation = new THREE.Quaternion()
const sphere = new THREE.Sphere()

/** What moves, or did a moment ago. All copies of a prefab are drawn at once, as a boat can have hundreds of walls on it. */
export class LiveMovers {
  private readonly all = new Map<number, Mover>()
  private readonly pools = new Map<string, Pool>()
  private readonly frustum = new THREE.Frustum()
  private readonly view = new THREE.Matrix4()
  private shadowed = 0
  private isGone = false
  /** Something close enough to be looked at changed its place in the last frame. */
  isMoving = false
  /** Dangerous things without a model: fire, which is only particles in the game. */
  readonly burning = new Map<number, { at: THREE.Vector3; path: string }>()

  constructor(
    private readonly root: THREE.Object3D,
    private readonly poses: Poses,
    /** Null without the game's files. */
    private readonly shapes: Shapes | null,
    private readonly boxes: LiveBoxes,
    private readonly shadows: () => MovingShadows,
    private readonly piecesOf: (entity: LiveEntity) => Piece[],
    private readonly onShown: (id: number) => void
  ) {}

  has(id: number) {
    return this.all.has(id)
  }

  ids() {
    return this.all.keys()
  }

  /** How many models are still to come. */
  get left() {
    let left = 0
    for (const { isLoading } of this.pools.values()) if (isLoading) left++
    return left
  }

  put(entity: LiveEntity) {
    const known = this.all.get(entity.id)
    const pieces = this.shapes ? this.piecesOf(entity) : []
    // The same block is made of the very same pieces.
    if (known && known.seats.length === pieces.length && known.seats.every((x, i) => x.piece === pieces[i])) {
      known.entity = entity
      known.drawn = null
      if (known.isShown) this.onShown(entity.id)
      return
    }
    // Only what shows can stand in for the next.
    const before = known ? (known.isShown ? known.seats : known.before).filter((x) => x.slot >= 0) : []
    if (known) this.letGo(entity.id, known, new Set(before))
    const mover: Mover = { entity, seats: [], before, at: known?.at ?? new THREE.Matrix4(), reach: reachOf(entity.shown) * entity.scale, drawn: null, isShown: false, shadow: null }
    for (const seat of before) seat.mover = mover
    this.all.set(entity.id, mover)
    for (const piece of pieces) {
      const seat: Seat = { mover, piece, pool: this.poolOf(piece.path), slot: -1 }
      mover.seats.push(seat)
      seat.pool.members.add(seat)
      this.fill(seat)
    }
  }

  drop(id: number) {
    const mover = this.all.get(id)
    if (mover) this.letGo(id, mover)
  }

  private letGo(id: number, mover: Mover, kept?: Set<Seat>) {
    this.all.delete(id)
    this.boxes.delete(id)
    this.burning.delete(id)
    this.dropShadow(mover)
    this.empty([...mover.seats, ...mover.before].filter((x) => !kept?.has(x)))
  }

  private empty(seats: Seat[]) {
    for (const seat of seats) {
      const { pool, slot } = seat
      pool.members.delete(seat)
      if (slot >= 0) {
        pool.shape?.place(slot, NOTHING)
        pool.free.push(slot)
      }
      if (!pool.members.size) pool.emptySince = performance.now()
    }
  }

  private poolOf(path: string) {
    let pool = this.pools.get(path)
    if (!pool) this.pools.set(path, (pool = { path, shape: null, room: 0, free: [], members: new Set(), casters: [], isLoading: false, isMissing: false, emptySince: 0 }))
    return pool
  }

  /** Gives it a copy, or has more of them made. */
  private fill(seat: Seat) {
    const { pool } = seat
    if (seat.slot >= 0 || pool.isMissing) return
    const slot = pool.free.pop()
    if (slot === undefined) return void this.enlarge(pool)
    seat.slot = slot
    seat.mover.drawn = null
  }

  private async enlarge(pool: Pool) {
    const room = ROOMS.find((x) => x >= pool.members.size && x > pool.room)
    // More than the last of them nobody could tell apart.
    if (pool.isLoading || !room) return
    pool.isLoading = true
    const shape = await this.shapes!.hold(pool.path, room).catch(() => null)
    pool.isLoading = false
    if (this.isGone || this.pools.get(pool.path) !== pool) return shape?.release()
    if (!shape) {
      // Those that have a copy already keep it.
      pool.isMissing = !pool.shape
      return
    }
    const old = pool.shape
    for (const { mover } of pool.members) this.dropShadow(mover)
    // Until something is put there each part is where the prefab has it, which shadows start from.
    pool.casters = shape.casters.map((x) => {
      const mesh = x as THREE.InstancedMesh
      const matrix = new THREE.Matrix4()
      mesh.getMatrixAt(0, matrix)
      return { mesh, matrix }
    })
    shape.place(0, NOTHING)
    Object.assign(pool, { shape, room, free: Array.from({ length: room }, (_, i) => room - 1 - i) })
    for (const seat of pool.members) {
      seat.slot = -1
      this.fill(seat)
    }
    this.root.add(shape.object)
    old?.release()
  }

  update(time: number, camera: THREE.PerspectiveCamera) {
    this.isMoving = false
    this.frustum.setFromProjectionMatrix(this.view.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse), THREE.WebGLCoordinateSystem, camera.reversedDepth)
    const seen = new Set<Pool>()
    for (const [id, mover] of this.all) {
      if (mover.drawn === null || mover.drawn < this.poses.movedAt(id)) this.place(id, mover, time, camera)
      const seats = mover.before.length ? mover.before : mover.seats
      if (seats.every((x) => x.slot < 0 || seen.has(x.pool))) continue
      const { elements: m } = mover.at
      // The camera's space has z the other way.
      sphere.set(position.set(m[12], m[13], -m[14]), mover.reach + 3)
      if (this.frustum.intersectsSphere(sphere)) for (const { pool, slot } of seats) if (slot >= 0) seen.add(pool)
    }
    const now = performance.now()
    for (const [path, pool] of this.pools) {
      if (pool.shape) pool.shape.object.visible = seen.has(pool)
      if (pool.members.size || pool.isLoading || now - pool.emptySince < KEEP) continue
      pool.shape?.release()
      this.pools.delete(path)
    }
    if (now - this.shadowed > SHADOWS_EVERY) this.chooseShadows(now, camera)
  }

  private place(id: number, mover: Mover, time: number, camera: THREE.PerspectiveCamera) {
    const place = this.poses.at(id, time)
    if (!place) return
    const { entity, seats } = mover
    // Somebody may make it larger.
    mover.reach = reachOf(entity.shown) * entity.scale
    const isMissing = seats.every((x) => x.pool.isMissing)
    position.copy(place.position)
    rotation.copy(place.rotation)
    lieDown(entity.shown, position, rotation)
    matrixOf({ position, rotation }, entity.scale, mover.at)
    const { kind } = entity.look
    if (seats.length && isMissing && kind === 'danger') this.burning.set(id, { at: position.clone(), path: seats[0].piece.path })
    else if (isMissing) {
      // In a state in which it shows nothing there is nothing to see.
      if ((!seats.length || (!isUnseen(entity) && splitState(splitSkin(seats[0].piece.path).name).flags === null)) && boxAt(entity.shown, mover.at, box)) this.boxes.set(id, box, colorOf(kind))
    } else {
      // Its models are still being read.
      const isReady = !seats.some((x) => x.slot < 0 && !x.pool.isMissing)
      for (const { pool, slot, piece } of isReady ? seats : mover.before) if (slot >= 0) pool.shape!.place(slot, piece.at ? part.multiplyMatrices(mover.at, piece.at) : mover.at)
      if (!isReady) return
    }
    if (mover.before.length) {
      this.empty(mover.before)
      mover.before = []
    }
    mover.drawn = time
    this.isMoving ||= Math.hypot(position.x - camera.position.x, position.y - camera.position.y, -position.z - camera.position.z) < NEAR
    if (mover.shadow) this.moveShadow(mover)
    if (mover.isShown) return
    mover.isShown = true
    this.onShown(id)
  }

  /** Those that show, for whoever draws what particles they have. Building blocks have none. */
  *emitting(): Iterable<MovingEffect> {
    for (const [id, { seats, at, isShown }] of this.all) if (isShown && seats.length && !seats[0].piece.at) yield { key: String(id), path: seats[0].piece.path, matrix: at }
  }

  /** Those that are in the way of who walks, piece by piece. */
  *solids(): Iterable<MovingThing> {
    for (const [id, { entity, seats, at, isShown, reach }] of this.all) {
      if (!isShown || !SOLID.has(entity.look.kind)) continue
      for (const [i, { piece }] of seats.entries()) yield { key: `${id}/${i}`, path: piece.path, matrix: piece.at ? part.multiplyMatrices(at, piece.at) : at, reach }
    }
  }

  private chooseShadows(now: number, camera: THREE.PerspectiveCamera) {
    this.shadowed = now
    const casting: { mover: Mover; size: number }[] = []
    for (const mover of this.all.values()) {
      if (!mover.isShown || mover.seats.every((x) => x.slot < 0) || mover.reach < SHADOW_LEAST) continue
      const { elements: m } = mover.at
      const away = Math.hypot(m[12] - camera.position.x, m[13] - camera.position.y, -m[14] - camera.position.z)
      if (away - mover.reach < SHADOW_RANGE) casting.push({ mover, size: mover.reach / Math.max(1, away) })
    }
    const chosen = new Set(casting.sort((a, b) => b.size - a.size).slice(0, MOST_SHADOWS).map((x) => x.mover))
    for (const mover of this.all.values()) {
      if (!chosen.has(mover)) this.dropShadow(mover)
      else if (!mover.shadow) this.addShadow(mover)
    }
  }

  private addShadow(mover: Mover) {
    const casters = mover.seats.flatMap(({ pool, piece, slot }) => (slot < 0 ? [] : pool.casters.map((x) => ({ mesh: x.mesh, matrix: piece.at ? new THREE.Matrix4().multiplyMatrices(piece.at, x.matrix) : x.matrix }))))
    if (!casters.length) return
    const group = new THREE.Group()
    group.matrixAutoUpdate = false
    // Only the shadows are drawn of it.
    group.visible = false
    for (const { mesh, matrix } of casters) {
      const copy = new THREE.InstancedMesh(mesh.geometry, mesh.material, 1)
      copy.setMatrixAt(0, matrix)
      copy.matrixAutoUpdate = copy.frustumCulled = false
      copy.castShadow = true
      group.add(copy)
    }
    mover.shadow = group
    this.root.add(group)
    this.moveShadow(mover)
  }

  private moveShadow({ shadow, at, reach }: Mover) {
    shadow!.matrix.copy(at)
    shadow!.matrixWorldNeedsUpdate = true
    const { elements: m } = at
    this.shadows().move(shadow!, position.set(m[12], m[13], -m[14]), reach * 1.1)
  }

  private dropShadow(mover: Mover) {
    const { shadow } = mover
    if (!shadow) return
    mover.shadow = null
    this.shadows().remove(shadow)
    shadow.removeFromParent()
    for (const copy of shadow.children) (copy as THREE.InstancedMesh).dispose()
  }

  clear() {
    for (const id of [...this.all.keys()]) this.drop(id)
  }

  dispose() {
    this.isGone = true
    this.clear()
    for (const { shape } of this.pools.values()) shape?.release()
    this.pools.clear()
  }
}
