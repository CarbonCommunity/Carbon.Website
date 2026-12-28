import * as THREE from 'three'
import type { LiveVector } from '../../../server/live'

/** How a mark looks: how large it gets (m), how long it's there (s), and what color its light has, or that of its dust. */
export interface MarkLook {
  size: number
  life: number
  color: THREE.Color
  /** Dust flies apart and settles, light just goes out. */
  isDust?: boolean
}

const BLAST: MarkLook = { size: 3.2, life: 0.45, color: new THREE.Color(5, 2.2, 0.6) }
const SMALL_BLAST: MarkLook = { size: 1.1, life: 0.3, color: new THREE.Color(4, 2, 0.7) }
/** Where a bullet comes from. */
export const SHOT: MarkLook = { size: 0.24, life: 0.09, color: new THREE.Color(5, 3.2, 1.2) }
const HIT: MarkLook = { size: 0.13, life: 0.22, color: new THREE.Color(1.6, 1.4, 1.1) }
const OTHER: MarkLook = { size: 0.16, life: 0.3, color: new THREE.Color(0.7, 0.75, 0.85) }
/** For what was destroyed. */
export const DUST: MarkLook = { size: 0.5, life: 0.9, color: new THREE.Color('#8d8171'), isDust: true }

/** What burns flickers with these. */
export const FLAME: MarkLook = { size: 0.5, life: 0.5, color: new THREE.Color(1.5, 0.6, 0.12) }

/** These are only heard, or are about people who are drawn anyway. */
const UNSEEN = /foot-?step|jump|land|sound|voice|gesture|radio|loot|inventory|deploy|pickup|open|close|lock|reload|dryfire|menu|notice|craft|eat|drink|attack|swing|throw|strike/
/** What explodes also hits something, so the first that fits counts. */
const LOOKS: [RegExp, MarkLook][] = [
  [/(c4|rocket|satchel|mlrs|bradley|helicopter).*explo/, BLAST],
  [/explo|detonat/, SMALL_BLAST],
  [/muzzle/, SHOT],
  [/impact|hit|bullet|ricochet|slash|stab|blood/, HIT],
]
const known = new Map<string, MarkLook | null>()

/** What shows of an effect of the game for a moment. Null for those that are only heard. */
export function markOf(path: string) {
  let look = known.get(path)
  if (look === undefined) {
    const name = path.toLowerCase()
    look = LOOKS.find(([names]) => names.test(name))?.[1] ?? (UNSEEN.test(name) ? null : OTHER)
    known.set(path, look)
  }
  return look
}

const MOST = 200
/** Pieces a puff of dust has, how fast they fly apart (m/s), and how fast that ends (1/s). */
const PIECES = 5
const APART = 1.6
const SLOWING = 3

interface Mark {
  look: MarkLook
  at: THREE.Vector3
  velocity: THREE.Vector3 | null
  scale: number
  age: number
}

const matrix = new THREE.Matrix4()
const color = new THREE.Color()

class Balls {
  readonly mesh: THREE.InstancedMesh
  readonly all: Mark[] = []

  constructor(name: string, material: THREE.Material) {
    // From every side the same, so they need not be turned to the camera.
    this.mesh = new THREE.InstancedMesh(new THREE.IcosahedronGeometry(1, 2), material, MOST)
    this.mesh.instanceColor = new THREE.InstancedBufferAttribute(new Float32Array(MOST * 3), 3)
    this.mesh.name = name
    this.mesh.frustumCulled = this.mesh.visible = false
  }

  add(mark: Mark) {
    if (this.all.length >= MOST) this.all.shift()
    this.all.push(mark)
  }

  update(seconds: number, draw: (mark: Mark, part: number) => number) {
    const { all, mesh } = this
    if (!all.length && !mesh.visible) return
    let count = 0
    for (const mark of all) {
      const part = mark.age / mark.look.life
      mark.age += seconds
      if (part >= 1) continue
      const size = Math.max(1e-3, draw(mark, part) * mark.scale)
      mesh.setMatrixAt(count, matrix.makeScale(size, size, size).setPosition(mark.at))
      mesh.setColorAt(count, color)
      all[count++] = mark
    }
    all.length = count
    mesh.count = count
    mesh.visible = count > 0
    mesh.instanceMatrix.needsUpdate = mesh.instanceColor!.needsUpdate = true
  }

  dispose() {
    this.mesh.removeFromParent()
    this.mesh.geometry.dispose()
    ;(this.mesh.material as THREE.Material).dispose()
    this.mesh.dispose()
  }
}

/** Small signs of what happens somewhere, gone a moment later: a flash for what is shot or explodes, and dust for what breaks. */
export class Marks {
  readonly group = new THREE.Group()
  private readonly lights = new Balls('Flashes', new THREE.MeshBasicMaterial({ transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, fog: false }))
  private readonly dust = new Balls('Dust', new THREE.MeshStandardMaterial({ transparent: true, opacity: 0.5, roughness: 1, depthWrite: false }))

  constructor() {
    this.group.name = 'Marks'
    this.group.add(this.lights.mesh, this.dust.mesh)
  }

  get isMoving() {
    return this.lights.all.length + this.dust.all.length > 0
  }

  add(look: MarkLook, { x, y, z }: LiveVector, scale = 1) {
    if (!look.isDust) return this.lights.add({ look, at: new THREE.Vector3(x, y, z), velocity: null, scale, age: 0 })
    for (let i = 0; i < PIECES; i++) {
      const velocity = new THREE.Vector3().randomDirection().multiplyScalar(APART * Math.sqrt(scale))
      velocity.y = Math.abs(velocity.y)
      this.dust.add({ look, at: new THREE.Vector3(x, y, z).addScaledVector(velocity, 0.15), velocity, scale: scale * (0.6 + Math.random() * 0.6), age: 0 })
    }
  }

  update(seconds: number) {
    this.lights.update(seconds, ({ look }, part) => {
      // Light adds up, so none of it is as good as gone.
      color.copy(look.color).multiplyScalar((1 - part) ** 2)
      return look.size * (0.55 + 0.45 * part)
    })
    this.dust.update(seconds, ({ look, at, velocity }, part) => {
      color.copy(look.color)
      at.addScaledVector(velocity!, seconds)
      velocity!.multiplyScalar(Math.exp(-seconds * SLOWING))
      return look.size * Math.sin(Math.PI * Math.min(1, 0.15 + part * 0.85))
    })
  }

  clear() {
    this.lights.all.length = this.dust.all.length = 0
  }

  dispose() {
    this.group.removeFromParent()
    this.lights.dispose()
    this.dust.dispose()
  }
}
