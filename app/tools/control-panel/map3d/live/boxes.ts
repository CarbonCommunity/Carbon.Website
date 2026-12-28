import * as THREE from 'three'

const ROOM = 256
const matrix = new THREE.Matrix4()

/** Plain boxes, drawn all at once: for what there is no model of. */
export class LiveBoxes {
  readonly group = new THREE.Group()
  private mesh: THREE.InstancedMesh | null = null
  private readonly geometry = new THREE.BoxGeometry(1, 1, 1)
  private readonly material = new THREE.MeshStandardMaterial({ roughness: 0.8, emissive: '#ffffff', emissiveIntensity: 0.04 })
  private readonly slots = new Map<number, number>()
  private readonly ids: number[] = []
  /** From which to which one something changed. */
  private first = Infinity
  private last = -1

  constructor(name: string) {
    this.group.name = name
  }

  has(id: number) {
    return this.slots.has(id)
  }

  set(id: number, at: THREE.Matrix4, color: THREE.Color) {
    let slot = this.slots.get(id)
    if (slot === undefined) {
      slot = this.ids.push(id) - 1
      this.slots.set(id, slot)
      this.grow()
    }
    this.mesh!.setMatrixAt(slot, at)
    this.mesh!.setColorAt(slot, color)
    this.touch(slot)
  }

  delete(id: number) {
    const slot = this.slots.get(id)
    if (slot === undefined) return
    this.slots.delete(id)
    // The last one takes its place.
    const moved = this.ids.pop()!
    if (moved !== id) {
      const { instanceMatrix, instanceColor } = this.mesh!
      this.ids[slot] = moved
      this.slots.set(moved, slot)
      instanceMatrix.array.copyWithin(slot * 16, this.ids.length * 16, this.ids.length * 16 + 16)
      instanceColor!.array.copyWithin(slot * 3, this.ids.length * 3, this.ids.length * 3 + 3)
      this.touch(slot)
    }
    this.last = Math.min(this.last, this.ids.length - 1)
    this.count()
  }

  clear() {
    this.slots.clear()
    this.ids.length = 0
    this.first = Infinity
    this.last = -1
    this.count()
  }

  private touch(slot: number) {
    this.first = Math.min(this.first, slot)
    this.last = Math.max(this.last, slot)
  }

  private count() {
    if (!this.mesh) return
    this.mesh.count = this.ids.length
    // Three.js would still set everything up for a draw of nothing.
    this.mesh.visible = this.ids.length > 0
  }

  private grow() {
    const { mesh } = this
    if (!mesh || mesh.instanceMatrix.count < this.ids.length) {
      const next = new THREE.InstancedMesh(this.geometry, this.material, Math.max(ROOM, this.ids.length * 2))
      next.instanceColor = new THREE.InstancedBufferAttribute(new Float32Array(next.instanceMatrix.count * 3), 3)
      next.frustumCulled = false
      next.receiveShadow = true
      if (mesh) {
        next.instanceMatrix.array.set(mesh.instanceMatrix.array)
        next.instanceColor.array.set(mesh.instanceColor!.array)
        mesh.removeFromParent()
        mesh.dispose()
      }
      this.group.add((this.mesh = next))
    }
    this.count()
  }

  /** Whether anything was changed since the last frame. */
  update() {
    if (!this.mesh || this.last < this.first) return false
    for (const [attribute, size] of [[this.mesh.instanceMatrix, 16], [this.mesh.instanceColor!, 3]] as const) {
      attribute.clearUpdateRanges()
      attribute.addUpdateRange(this.first * size, (this.last - this.first + 1) * size)
      attribute.needsUpdate = true
    }
    this.first = Infinity
    this.last = -1
    return true
  }

  dispose() {
    this.group.removeFromParent()
    this.mesh?.dispose()
    this.geometry.dispose()
    this.material.dispose()
  }
}

/** For what is about to be put somewhere. */
export const matrixOf = ({ position, rotation }: { position: THREE.Vector3; rotation: THREE.Quaternion }, scale: number, out = matrix) => out.compose(position, rotation, size.setScalar(scale))
const size = new THREE.Vector3()
