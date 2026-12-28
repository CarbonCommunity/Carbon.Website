import * as THREE from 'three'
import type { LiveVector } from '../../../server/live'

/** As many as are in the air at once. New ones take the place of the oldest. */
const MOST = 160
/** How long one is drawn at most (s), how much of its way shows as a line (s), and how long that is (m). */
const LIFE = 0.7
const TRAIL = 0.012
const SHORTEST = 1.5
const LONGEST = 9
/** As thick as this, or as this much of how far away it is: about a pixel and a half. */
const THICK = 0.015
const THIN_FROM = 0.0013
/** The game's own pull on them (m/s²). */
const FALL = 9.81
const COLOR = new THREE.Color(4.2, 2.9, 1.25)

interface Bullet {
  at: THREE.Vector3
  velocity: THREE.Vector3
  age: number
  /** Whether it began over the land, or below it, as in tunnels. */
  isAbove: boolean
}

const AHEAD = new THREE.Vector3(0, 0, 1)
const matrix = new THREE.Matrix4()
const middle = new THREE.Vector3()
const way = new THREE.Vector3()
const turned = new THREE.Quaternion()
const size = new THREE.Vector3()

/** Bullets on their way, as short bright lines. */
export class Bullets {
  readonly mesh: THREE.InstancedMesh
  private readonly all: Bullet[] = []

  constructor() {
    this.mesh = new THREE.InstancedMesh(new THREE.BoxGeometry(1, 1, 1), new THREE.MeshBasicMaterial({ color: COLOR, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, fog: false }), MOST)
    this.mesh.name = 'Bullets'
    this.mesh.frustumCulled = this.mesh.visible = false
  }

  get isMoving() {
    return this.all.length > 0
  }

  add({ x, y, z }: LiveVector, velocity: LiveVector, ground: number) {
    if (Math.hypot(velocity.x, velocity.y, velocity.z) < 1) return
    if (this.all.length >= MOST) this.all.shift()
    this.all.push({ at: new THREE.Vector3(x, y, z), velocity: new THREE.Vector3(velocity.x, velocity.y, velocity.z), age: 0, isAbove: y > ground })
  }

  update(seconds: number, camera: THREE.Camera, groundAt: (x: number, z: number) => number) {
    const { all, mesh } = this
    if (!all.length && !mesh.visible) return
    let count = 0
    for (const bullet of all) {
      const { at, velocity } = bullet
      const isNew = !bullet.age
      bullet.age += seconds
      if (!isNew) at.addScaledVector(velocity, seconds)
      velocity.y -= FALL * seconds
      if (bullet.age > LIFE || (bullet.isAbove && at.y < groundAt(at.x, at.z))) continue
      const speed = velocity.length()
      const long = Math.min(LONGEST, Math.max(SHORTEST, speed * TRAIL))
      way.copy(velocity).divideScalar(speed)
      middle.copy(at).addScaledVector(way, long / 2)
      const away = Math.hypot(middle.x - camera.position.x, middle.y - camera.position.y, -middle.z - camera.position.z)
      const thick = Math.max(THICK, away * THIN_FROM)
      matrix.compose(middle, turned.setFromUnitVectors(AHEAD, way), size.set(thick, thick, long))
      mesh.setMatrixAt(count, matrix)
      all[count++] = bullet
    }
    all.length = count
    mesh.count = count
    mesh.visible = count > 0
    mesh.instanceMatrix.needsUpdate = true
  }

  clear() {
    this.all.length = 0
  }

  dispose() {
    this.mesh.removeFromParent()
    this.mesh.geometry.dispose()
    ;(this.mesh.material as THREE.Material).dispose()
    this.mesh.dispose()
  }
}
