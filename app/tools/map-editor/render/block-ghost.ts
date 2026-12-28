import * as THREE from 'three'
import type { HeldShape } from '../../control-panel/map3d/render/shapes'
import type { Three, Turn } from '../../rust-files/building/space'
import { frontOf, GuideLook } from './block-guide'

/** So many are kept: next to other blocks one changes its parts again and again. */
const KEPT = 12
/** After the water, so that shows through as well. The front goes first. */
const [FRONT, OWN] = [3, 4]

/** The block that is about to be placed. */
export class BlockGhost {
  private readonly held = new Map<string, HeldShape | null>()
  private shown: HeldShape | null = null
  private wanted = ''
  private readonly guide = new GuideLook()

  constructor(
    private readonly root: THREE.Object3D,
    private readonly hold: (look: string, over: GuideLook['over']) => Promise<HeldShape | null>
  ) {}

  /** False while another look is still shown, as this one is being read. */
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
    if (!shown) return false
    shown.object.visible = true
    shown.object.matrix.compose(new THREE.Vector3(...position), new THREE.Quaternion(...rotation), new THREE.Vector3(1, 1, 1))
    shown.object.matrixWorldNeedsUpdate = true
    this.guide.isGood = isGood
    return shown === next
  }

  hide() {
    if (this.shown) this.shown.object.visible = false
  }

  private async read(look: string) {
    this.held.set(look, null)
    const shape = await this.hold(look, this.guide.over)
    if (!this.held.has(look)) return shape?.release()
    // Asked again after a while, not with every picture.
    if (!shape) return void setTimeout(() => this.held.get(look) === null && this.held.delete(look), 1000)
    this.held.set(look, shape)
    for (const part of partsOf(shape)) {
      const front = frontOf(part)
      front.renderOrder = FRONT
      part.renderOrder = OWN
      shape.object.add(front)
    }
    for (const [key, old] of this.held) {
      if (this.held.size <= KEPT) break
      if (old && old !== this.shown && key !== this.wanted) this.drop(key)
    }
  }

  private drop(look: string) {
    const shape = this.held.get(look)
    this.held.delete(look)
    if (!shape) return
    if (shape === this.shown) this.shown = null
    for (const part of partsOf(shape)) {
      for (const material of [part.material].flat()) material.dispose()
      if (part.renderOrder === FRONT) part.dispose()
    }
    shape.release()
  }

  clear() {
    this.wanted = ''
    for (const look of [...this.held.keys()]) this.drop(look)
  }

  dispose() {
    this.clear()
  }
}

const partsOf = ({ object }: HeldShape) => object.children.filter((x): x is THREE.InstancedMesh => x instanceof THREE.InstancedMesh)
