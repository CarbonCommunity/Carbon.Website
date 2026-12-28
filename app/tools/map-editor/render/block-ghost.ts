import * as THREE from 'three'
import type { HeldShape } from '../../control-panel/map3d/render/shapes'
import type { Three, Turn } from '../../rust-files/building/space'

/** So many are kept: next to other blocks one changes its parts again and again. */
const KEPT = 12

/** The block that is about to be placed: as it will look, in the blue of the game, or in red where it can't go. */
export class BlockGhost {
  private readonly held = new Map<string, HeldShape | null>()
  private shown: HeldShape | null = null
  private wanted = ''
  private readonly good = tintOf('#2f8fe8', 0.34)
  private readonly bad = tintOf('#e02c14', 0.62)
  private readonly tints = new Map<HeldShape, THREE.InstancedMesh[]>()

  constructor(
    private readonly root: THREE.Object3D,
    private readonly hold: (look: string) => Promise<HeldShape | null>
  ) {}

  show(look: string, position: Three, rotation: Turn, isGood: boolean) {
    this.wanted = look
    const next = this.held.get(look)
    if (next === undefined) void this.read(look)
    // The last one stays until this one is there.
    if (next && next !== this.shown) {
      this.shown?.object.removeFromParent()
      this.shown = next
      this.root.add(next.object)
      // The newest ones are at the end.
      this.held.delete(look)
      this.held.set(look, next)
    }
    const { shown } = this
    if (!shown) return
    shown.object.visible = true
    shown.object.matrix.compose(new THREE.Vector3(...position), new THREE.Quaternion(...rotation), new THREE.Vector3(1, 1, 1))
    shown.object.matrixWorldNeedsUpdate = true
    for (const mesh of this.tints.get(shown) ?? []) mesh.material = isGood ? this.good : this.bad
  }

  hide() {
    if (this.shown) this.shown.object.visible = false
  }

  private async read(look: string) {
    this.held.set(look, null)
    const shape = await this.hold(look)
    if (!this.held.has(look)) return shape?.release()
    if (!shape) return void this.held.delete(look)
    this.held.set(look, shape)
    const parts = shape.object.children.filter((x): x is THREE.InstancedMesh => x instanceof THREE.InstancedMesh)
    this.tints.set(shape, parts.map((part) => {
      const mesh = new THREE.InstancedMesh(part.geometry, this.good, 1)
      mesh.instanceMatrix.copy(part.instanceMatrix)
      mesh.matrixAutoUpdate = false
      mesh.frustumCulled = false
      mesh.renderOrder = 2
      shape.object.add(mesh)
      return mesh
    }))
    for (const [key, old] of this.held) {
      if (this.held.size <= KEPT) break
      if (old && old !== this.shown && key !== this.wanted) this.drop(key)
    }
  }

  private drop(look: string) {
    const shape = this.held.get(look)
    this.held.delete(look)
    if (!shape) return
    for (const mesh of this.tints.get(shape) ?? []) mesh.removeFromParent()
    this.tints.delete(shape)
    if (shape === this.shown) this.shown = null
    shape.release()
  }

  clear() {
    this.wanted = ''
    for (const look of [...this.held.keys()]) this.drop(look)
  }

  dispose() {
    this.clear()
    this.good.dispose()
    this.bad.dispose()
  }
}

const tintOf = (color: string, opacity: number) => new THREE.MeshBasicMaterial({ color, opacity, transparent: true, depthWrite: false, toneMapped: false, polygonOffset: true, polygonOffsetFactor: -1, polygonOffsetUnits: -1 })
