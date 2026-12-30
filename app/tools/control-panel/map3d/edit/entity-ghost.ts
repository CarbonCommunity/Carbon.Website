import * as THREE from 'three'
import type { HeldShape, Shapes } from '../render/shapes'

/** What is about to be spawned, where it would stand. Without the game's files it is a plain box. */
export class EntityGhost {
  readonly group = new THREE.Group()
  private readonly box = new THREE.Box3Helper(new THREE.Box3(new THREE.Vector3(-0.5, 0, -0.5), new THREE.Vector3(0.5, 1, 0.5)), new THREE.Color('#7fd0ee'))
  private path = ''
  private by: Shapes | null = null
  private held: HeldShape | null = null

  constructor(
    root: THREE.Object3D,
    private readonly shapes: () => Shapes | null,
    /** The model depends on where it stands: some have snow on them. */
    private readonly biome: () => number | undefined
  ) {
    this.group.matrixAutoUpdate = this.group.visible = false
    this.group.add(this.box)
    root.add(this.group)
  }

  /** Whether it can be seen on the map instead of its card. */
  get isThere() {
    return this.group.visible
  }

  /** The box around its model, once that is known. */
  get bounds() {
    return this.shapes()?.peek(this.path)?.box ?? null
  }

  /** Call every frame. An empty path is nothing. */
  take(path: string) {
    const shapes = this.shapes()
    if (path === this.path && shapes === this.by) return
    this.path = path
    this.by = shapes
    this.held?.release()
    this.held = null
    this.box.visible = true
    if (!path) this.group.visible = false
    if (!path || !shapes) return
    void shapes.of(path)
    void shapes.hold(path, 1, this.biome()).catch(() => null).then((held) => {
      if (!held) return
      if (this.path !== path || this.by !== shapes) return held.release()
      this.held = held
      this.box.visible = false
      this.group.add(held.object)
    })
  }

  put(matrix: THREE.Matrix4 | null) {
    this.group.visible = !!matrix && !!this.path
    if (!matrix) return
    this.group.matrix.copy(matrix)
    this.group.matrixWorldNeedsUpdate = true
  }

  dispose() {
    this.path = ''
    this.held?.release()
    this.box.dispose()
    this.group.removeFromParent()
  }
}
