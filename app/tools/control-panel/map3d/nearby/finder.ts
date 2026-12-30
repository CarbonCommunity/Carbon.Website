import * as THREE from 'three'
import type { LiveVector } from '../../../server/live'
import { POSE } from '../../../server/live'
import type { LiveLayer } from '../live/live-layer'
import type { MapScene } from '../render/map-scene'
import type { Navigation } from '../render/navigation'
import type { PlacedPrefabs } from '../render/placed-prefabs'
import type { PropLoader } from '../render/prop-loader'
import type { Shapes } from '../render/shapes'
import { splitSkin } from '../../../rust-files/skin'

/** An entity of the server by its number, or a piece of the map by its key. */
export type ThingId = `e${number}` | `m${number}`
export const entityId = (id: number): ThingId => `e${id}`
export const pieceId = (key: number): ThingId => `m${key}`
export const isEntity = (id: ThingId) => id[0] === 'e'
export const numberOf = (id: ThingId) => Number(id.slice(1))

/** What the map itself has somewhere. */
export interface Piece {
  key: number
  path: string
  position: LiveVector
}

/** The lines around something on screen, and where its name goes (px from the corner of the picture). */
export interface Frame {
  lines: string
  x: number
  y: number
  /** Metres from the camera. */
  far: number
}

interface Parts {
  live: LiveLayer | null
  placed: PlacedPrefabs | null
  loader: PropLoader | null
  shapes: Shapes | null
}

/** No side of a frame is shorter than this (m), so small things can be found as well. */
const SMALLEST = 0.35
/** The room someone takes who stands, and who lies in any direction (m). */
export const STANDING = new THREE.Vector3(0.8, 1.85, 0.8)
export const LYING = new THREE.Vector3(1.9, 0.6, 1.9)
/** The camera stops so far from something, by how far it reaches, and never closer than this (m). It looks down this steeply. */
const STOP = 2.8
const CLOSEST = 5
const STEEP = THREE.MathUtils.degToRad(28)
const STEEPEST = THREE.MathUtils.degToRad(82)
/** So far above the land (m). On a slope it looks down steeper for that. */
const CLEAR = 1.2
/** Lines end this far in front of the camera (m). */
const FRONT = 0.1
/** Corners count in bits: X, Y and Z. Those that differ in one of them have a line in between. */
const EDGES = [0, 1, 2, 3, 4, 5, 6, 7].flatMap((from) => [1, 2, 4].flatMap((bit) => (from & bit ? [] : [[from, from | bit] as const])))

const matrix = new THREE.Matrix4()
const toCamera = new THREE.Matrix4()
const scale = new THREE.Vector3()
const center = new THREE.Vector3()
const size = new THREE.Vector3()
const upright = new THREE.Quaternion()
const corners = Array.from({ length: 8 }, () => new THREE.Vector3())
const from = new THREE.Vector3()
const to = new THREE.Vector3()

/** Knows what is around the camera besides what the server tells, where all of it is on screen, and the way there. */
export class Finder {
  constructor(
    private readonly scene: MapScene,
    private readonly parts: () => Parts
  ) {}

  /** In the game's space. */
  get eye(): LiveVector {
    const { x, y, z } = this.scene.camera.position
    return { x, y, z: -z }
  }

  /** What the map has so far around a place. Not what only exists for the server or in the editor, nor what an entity shows instead. */
  pieces(around: LiveVector, radius: number): Piece[] {
    const { live, placed, loader } = this.parts()
    if (!placed || !loader) return []
    const found: Piece[] = []
    const taken = live?.keysOnMap()
    for (const path of placed.paths) {
      if (!loader.isSeen(path)) continue
      const { name } = splitSkin(path)
      for (const key of placed.keysOf(path)) {
        const [x, y, z] = placed.positionOf(key)
        if (Math.abs(x - around.x) > radius || Math.abs(z - around.z) > radius || Math.hypot(x - around.x, y - around.y, z - around.z) > radius) continue
        if (!taken?.has(key) && !live?.isTaken(key)) found.push({ key, path: name, position: { x, y, z } })
      }
    }
    return found
  }

  /** One of them, however far away. Null when the map it was on is gone. */
  piece(key: number): Piece | null {
    const { placed } = this.parts()
    if (!placed?.has(key)) return null
    const [x, y, z] = placed.positionOf(key)
    return { key, path: splitSkin(placed.pathOf(key)).name, position: { x, y, z } }
  }

  /** Puts its box in `matrix`, `center` and `size`, in the game's space. False when it isn't there. */
  private find(id: ThingId) {
    const { live, placed, shapes } = this.parts()
    const number = numberOf(id)
    if (!isEntity(id)) {
      // Keys belong to a map that can be gone.
      if (!placed || !shapes || !placed.has(number)) return false
      matrix.copy(placed.matrixOf(number))
      const path = placed.pathOf(number)
      const box = shapes.peek(path)?.box
      if (!box) void shapes.of(path)
      if (box) {
        box.getCenter(center)
        box.getSize(size)
      } else {
        center.set(0, 0, 0)
        size.set(0, 0, 0)
      }
      return true
    }
    const entity = live?.feed.entities.get(number)
    const place = entity && live!.placeOf(number)
    if (!place) return false
    if (entity.person) {
      const isLying = entity.isDead || entity.isWounded || (entity.person.pose.state & POSE.sleeping) !== 0
      size.copy(isLying ? LYING : STANDING)
      center.set(0, size.y / 2, 0)
      matrix.compose(place.position, upright, scale.set(1, 1, 1))
      return true
    }
    const box = entity.shown
    center.set(box.center.x, box.center.y, box.center.z)
    size.set(box.size.x, box.size.y, box.size.z)
    matrix.compose(place.position, place.rotation, scale.setScalar(entity.scale))
    return true
  }

  /** Null when it's gone, or behind the camera. */
  frame(id: ThingId, width: number, height: number): Frame | null {
    if (!this.find(id)) return null
    const { camera, root } = this.scene
    camera.updateMatrixWorld()
    size.max(scale.setScalar(SMALLEST)).multiplyScalar(0.5)
    toCamera.copy(camera.matrixWorldInverse).multiply(root.matrixWorld).multiply(matrix)
    corners.forEach((x, i) => x.set(center.x + (i & 1 ? size.x : -size.x), center.y + (i & 2 ? size.y : -size.y), center.z + (i & 4 ? size.z : -size.z)).applyMatrix4(toCamera))
    const far = center.applyMatrix4(toCamera).length()
    let lines = ''
    let [left, right, top] = [Infinity, -Infinity, Infinity]
    for (const [a, b] of EDGES) {
      from.copy(corners[a])
      to.copy(corners[b])
      if (from.z > -FRONT && to.z > -FRONT) continue
      if (from.z > -FRONT) from.lerp(to, (from.z + FRONT) / (from.z - to.z))
      else if (to.z > -FRONT) to.lerp(from, (to.z + FRONT) / (to.z - from.z))
      const ends = [from, to].map((x) => {
        x.applyMatrix4(camera.projectionMatrix)
        return [((x.x + 1) / 2) * width, ((1 - x.y) / 2) * height]
      })
      for (const [x, y] of ends) {
        left = Math.min(left, x)
        right = Math.max(right, x)
        top = Math.min(top, y)
      }
      lines += `M${ends.map((end) => end.map((x) => x.toFixed(1)).join(' ')).join('L')}`
    }
    return lines ? { lines, x: (left + right) / 2, y: top, far } : null
  }

  /** Flies there, from the side the camera is on. */
  async goTo(id: ThingId, navigation: Navigation) {
    const { placed, shapes } = this.parts()
    // How far away it stops goes by how large it is.
    if (!isEntity(id) && placed?.has(numberOf(id))) await shapes?.of(placed.pathOf(numberOf(id)))
    if (!this.find(id)) return
    this.goAround(center.applyMatrix4(matrix).applyMatrix4(this.scene.root.matrixWorld).clone(), (size.length() / 2) * matrix.getMaxScaleOnAxis(), navigation)
  }

  /** Flies to a place in three.js space that is `reach` metres to its edges. */
  goAround(target: THREE.Vector3, reach: number, navigation: Navigation) {
    const { scene } = this
    const side = scene.camera.position.clone().sub(target).setY(0)
    if (side.lengthSq() < 1e-4) side.set(0, 0, 1)
    const { wide, high } = scene.freePart
    const far = Math.max(CLOSEST, reach * STOP) / Math.max(0.5, Math.min(1, wide, high))
    // What is in a tunnel is looked at from in there.
    const isInTheOpen = navigation.heightAt(target) > -CLEAR
    for (let steep = STEEP; ; steep += 0.12) {
      side.setY(0).setLength(Math.cos(steep) * far).setY(Math.sin(steep) * far)
      const middle = scene.targetFor(target, side)
      const position = middle.clone().add(side)
      if (isInTheOpen && steep < STEEPEST && navigation.heightAt(position) < CLEAR) continue
      return navigation.goTo({ position: position.toArray(), target: middle.toArray() })
    }
  }
}
