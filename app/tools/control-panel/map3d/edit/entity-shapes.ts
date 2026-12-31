import * as THREE from 'three'
import { type Boxed, snapBox } from '../../../map-editor/render/box-snap'
import { firstHit, missOf } from '../../../map-editor/render/ray-parts'
import type { WorldPlace } from '../../../server/entity-tools'
import { POSE } from '../../../server/live'
import { splitSkin } from '../../../rust-files/skin'
import { isUnseen, lieDown, reachOf } from '../live/kinds'
import type { LiveEntity } from '../live/live-feed'
import type { LiveLayer } from '../live/live-layer'
import { LYING, STANDING } from '../nearby/finder'
import type { PlacedPrefabs } from '../render/placed-prefabs'
import type { Shapes } from '../render/shapes'

/** What the map has of models and of what is live. */
export interface MapParts {
  live: LiveLayer | null
  placed: PlacedPrefabs | null
  shapes: Shapes | null
}

/** A place on something, and the way that looks there, in the game's space. */
export interface Touched {
  far: number
  point: THREE.Vector3
  normal: THREE.Vector3
}

/** Hitting something itself counts before being in the box around it, and that before being next to it. */
const IN_BOX = 10
const BESIDE = 500
/** A click is answered with what is known by then (ms). */
const PICK_TIME = 250
/** What the map has around a place is looked for again when it moved this far (m). */
const AROUND_STEP = 4
const UP = new THREE.Vector3(0, 1, 0)

const inverse = new THREE.Matrix4()
const local = new THREE.Ray()
const at = new THREE.Vector3()
const size = new THREE.Vector3()
const center = new THREE.Vector3()
const turn = new THREE.Quaternion()

export const yawTurn = (degrees: number, out = new THREE.Quaternion()) => out.setFromAxisAngle(UP, degrees * THREE.MathUtils.DEG2RAD)
export const matrixAt = ({ position, rotation, scale }: WorldPlace, out = new THREE.Matrix4()) => out.compose(center.fromArray(position), turn.fromArray(rotation), size.setScalar(scale))

/** Where entities are and how large, and which one is where the pointer is. All in the game's space. */
export class EntityShapes {
  constructor(private readonly parts: () => MapParts) {}

  entity(id: number) {
    return this.parts().live?.feed.entities.get(id)
  }

  /** Where it is right now, and people turned the way they look. */
  placeOf(id: number): WorldPlace | null {
    const { live } = this.parts()
    const entity = this.entity(id)
    const place = entity && live!.placeOf(id)
    if (!place) return null
    const yaw = live!.yawOf(id)
    return { position: place.position.toArray(), rotation: (yaw === null ? place.rotation : yawTurn(yaw, turn)).toArray() as WorldPlace['rotation'], scale: entity.scale }
  }

  /** Where it is seen: the dead lie next to where the server has them. */
  matrixOf(id: number, place = this.placeOf(id)) {
    const entity = this.entity(id)
    if (!entity || !place) return null
    at.fromArray(place.position)
    turn.fromArray(place.rotation)
    if (!entity.person) lieDown(entity.shown, at, turn)
    return new THREE.Matrix4().compose(at, turn, size.setScalar(place.scale))
  }

  /** The box around it in its own space. */
  boxOf(entity: LiveEntity) {
    if (entity.person) {
      const isLying = entity.isDead || entity.isWounded || (entity.person.pose.state & POSE.sleeping) !== 0
      size.copy(isLying ? LYING : STANDING)
      return new THREE.Box3().setFromCenterAndSize(center.set(0, size.y / 2, 0), size)
    }
    const { shown } = entity
    const own = this.modelOf(entity)?.box
    if (own) return own.clone()
    return new THREE.Box3().setFromCenterAndSize(center.set(shown.center.x, shown.center.y, shown.center.z), size.set(shown.size.x, shown.size.y, shown.size.z).max(at.setScalar(0.1)))
  }

  /** Building blocks are made of parts that depend on what is next to them, so their box says more. */
  private modelOf({ look, shown, person }: LiveEntity) {
    return person || look.kind === 'building' ? null : (this.parts().shapes?.peek(shown.path) ?? null)
  }

  /** The prefab it is a copy of, with its skin, and whose edges are its own. Without one it gets a box. */
  lookOf(entity: LiveEntity) {
    return entity.person || entity.look.kind === 'building' ? undefined : (this.parts().live?.lookOf(entity) ?? entity.shown.path)
  }

  /** Reads those that aren't known yet, for as long as a click can wait. */
  private async read(entities: LiveEntity[]) {
    const { shapes } = this.parts()
    if (!shapes) return
    const paths = new Set(entities.filter((x) => !x.person && x.look.kind !== 'building' && shapes.reachOf(x.shown.path) === null).map((x) => x.shown.path))
    if (paths.size) await Promise.race([Promise.all([...paths].map((x) => shapes.of(x))), new Promise((resolve) => setTimeout(resolve, PICK_TIME))])
  }

  /** It is there for the server alone: volumes, and what keeps other things together. In the picture there is nothing to click on. */
  isInvisible(entity: LiveEntity) {
    return !entity.person && isUnseen(entity) && this.parts().shapes?.reachOf(entity.shown.path) === 0
  }

  /** Those the ray comes near to, with where they are. */
  private *near(ray: THREE.Ray, reach: number): Iterable<{ id: number; entity: LiveEntity }> {
    const { live } = this.parts()
    if (!live) return
    const { origin: o, direction: d } = ray
    for (const [id, entity] of live.feed.entities) {
      const { x: ex, y: ey, z: ez } = entity.parent || live.isHeld(id) ? (live.placeOf(id)?.position ?? entity.place.position) : entity.place.position
      const [x, y, z] = [ex - o.x, ey - o.y, ez - o.z]
      const along = x * d.x + y * d.y + z * d.z
      const own = (entity.person ? 2 : reachOf(entity.shown)) * entity.scale + 0.5
      if (along < -own || along - own > reach || x * x + y * y + z * z - along * along > own * own) continue
      yield { id, entity }
    }
  }

  /** The one that was drawn at a point, which is where the ray ends. */
  async pick(ray: THREE.Ray, point: THREE.Vector3 | null, ground: number): Promise<number | null> {
    if (!point) return null
    const far = ray.origin.distanceTo(point)
    const slack = 0.12 + far * 0.004
    const close = [...this.near(ray, far + 1)]
    await this.read(close.map((x) => x.entity))
    const isGround = point.y - ground < 0.25 + far * 0.002
    let best: { id: number; score: number } | null = null
    for (const { id, entity } of close) {
      const matrix = this.isInvisible(entity) ? null : this.matrixOf(id)
      if (!matrix) continue
      inverse.copy(matrix).invert()
      const box = this.boxOf(entity)
      if (box.distanceToPoint(at.copy(point).applyMatrix4(inverse)) * entity.scale > slack + 0.1) continue
      const large = box.getSize(size).length() * entity.scale
      const parts = this.modelOf(entity)?.parts
      let score = IN_BOX + large
      if (parts?.length) {
        const miss = missOf(local.copy(ray).applyMatrix4(inverse), parts, matrix, point)
        score = miss < slack ? miss : isGround ? Infinity : BESIDE + large
      } else if (isGround && box.distanceToPoint(at) * entity.scale > 0.05) score = Infinity
      if (score < (best?.score ?? Infinity)) best = { id, score }
    }
    return best?.id ?? null
  }

  /** All that a ray goes through, from near to far. */
  async through(ray: THREE.Ray, reach: number) {
    const close = [...this.near(ray, reach)]
    await this.read(close.map((x) => x.entity))
    return close.flatMap(({ id, entity }) => {
      const hit = this.isInvisible(entity) ? null : this.touch(ray, id, entity)
      return hit && hit.far < reach ? [{ id, far: hit.far }] : []
    }).sort((a, b) => a.far - b.far).map((x) => x.id)
  }

  /** Where a ray first meets one. */
  private touch(ray: THREE.Ray, id: number, entity: LiveEntity): Touched | null {
    const matrix = this.matrixOf(id)
    if (!matrix) return null
    local.copy(ray).applyMatrix4(inverse.copy(matrix).invert())
    const box = this.boxOf(entity)
    if (!local.intersectBox(box, at)) return null
    const parts = this.modelOf(entity)?.parts
    if (parts?.length) return firstHit(local, parts, matrix, ray.origin)
    // The side of the box it came in through is the one the place is on.
    box.getCenter(center)
    box.getSize(size).multiplyScalar(0.5)
    const from = at.clone().sub(center)
    const sides = from.toArray().map((x, i) => Math.abs(Math.abs(x) - size.getComponent(i)))
    const side = sides.indexOf(Math.min(...sides))
    const normal = new THREE.Vector3().setComponent(side, Math.sign(from.getComponent(side)) || 1).transformDirection(matrix)
    const point = at.clone().applyMatrix4(matrix)
    return { far: point.distanceTo(ray.origin), point, normal }
  }

  /** The first of those that the picture of the map doesn't have: what moves, and what is drawn as a box. */
  touchMoving(ray: THREE.Ray, reach: number, without: ReadonlySet<number>): Touched | null {
    const { live } = this.parts()
    let best: Touched | null = null
    for (const { id, entity } of this.near(ray, reach)) {
      if (without.has(id) || entity.person || live!.isStill(id) || this.isInvisible(entity)) continue
      const hit = this.touch(ray, id, entity)
      if (hit && hit.far < (best?.far ?? reach)) best = hit
    }
    return best
  }

  private around = { x: Infinity, z: Infinity, radius: 0, count: -1, keys: [] as number[] }

  /** The boxes of what is around a place, for sides to snap to: entities, and what the map itself has. What isn't known yet is read for next time. */
  boxesNear({ x, z }: { x: number; z: number }, radius: number, without: ReadonlySet<number>): Boxed[] {
    const { live, placed, shapes } = this.parts()
    const out: Boxed[] = []
    for (const [id, entity] of live?.feed.entities ?? []) {
      const { position } = entity.place
      if (without.has(id) || entity.person || Math.hypot(position.x - x, position.z - z) > radius || this.isInvisible(entity)) continue
      if (shapes && entity.look.kind !== 'building' && shapes.reachOf(entity.shown.path) === null) void shapes.of(entity.shown.path)
      const matrix = this.matrixOf(id)
      if (matrix) out.push({ matrix, box: snapBox(entity.look.path, this.boxOf(entity)) })
    }
    if (!placed || !shapes) return out
    const { around } = this
    if (Math.hypot(x - around.x, z - around.z) > AROUND_STEP || around.radius !== radius || around.count !== placed.size) {
      const keys: number[] = []
      for (const path of placed.paths) {
        for (const key of placed.keysOf(path)) {
          const [px, , pz] = placed.positionOf(key)
          if (Math.hypot(px - x, pz - z) < radius + AROUND_STEP) keys.push(key)
        }
      }
      this.around = { x, z, radius, count: placed.size, keys }
    }
    const taken = live?.keysOnMap()
    for (const key of this.around.keys) {
      if (taken?.has(key) || live?.isTaken(key)) continue
      const path = placed.pathOf(key)
      const shape = shapes.peek(path)
      if (!shape) void shapes.of(path)
      else if (shape.parts.length) out.push({ matrix: placed.matrixOf(key), box: snapBox(splitSkin(path).name, shape.box) })
    }
    return out
  }
}
