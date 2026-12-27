import * as THREE from 'three'
import type { PrefabSet } from '../world/map-data'
import type { PropLoader } from './prop-loader'
import type { Placement } from './prop-renderer'
import { BIOME_DEEP_SEA, type TerrainField } from './terrain-field'

/** The floor of the deep sea, and what is in it right now. It comes and goes on the server, unlike the map itself. */
export class DeepSeaLayer {
  readonly floor: THREE.Mesh
  private loader: PropLoader | null = null
  /** What each prefab has there: in which stream cells, and where exactly. */
  private readonly shown = new Map<string, { cells: number[]; places: string }>()

  constructor({ outlying }: TerrainField) {
    const { x0, x1, z0, z1, floor } = outlying!
    this.floor = new THREE.Mesh(new THREE.PlaneGeometry(x1 - x0, z1 - z0).rotateX(-Math.PI / 2), new THREE.MeshStandardMaterial({ name: 'Deep sea floor', color: '#8f8566', roughness: 1, metalness: 0, side: THREE.DoubleSide }))
    this.floor.name = 'Deep sea floor'
    this.floor.position.set((x0 + x1) / 2, floor, (z0 + z1) / 2)
    this.floor.receiveShadow = false
  }

  /** Puts these there and takes away the rest, unless there is more to come. What stays where it was isn't loaded again. */
  fill(loader: PropLoader, set: PrefabSet, hasMore: boolean) {
    if (loader !== this.loader) this.shown.clear()
    this.loader = loader
    const wanted = new Map<string, Map<number, Placement[]>>()
    const [position, rotation, scale, matrix] = [new THREE.Vector3(), new THREE.Quaternion(), new THREE.Vector3(), new THREE.Matrix4()]
    for (let i = 0; i < set.count; i++) {
      const path = set.paths[set.pathIndex[i]]
      if (!path) continue
      matrix.compose(position.fromArray(set.positions, i * 3), rotation.fromArray(set.rotations, i * 4), scale.fromArray(set.scales, i * 3))
      let cells = wanted.get(path)
      if (!cells) wanted.set(path, (cells = new Map()))
      const cell = loader.cellOf(position.x, position.z)
      const placement: Placement = { matrix: matrix.toArray(new Float32Array(16)), biome: BIOME_DEEP_SEA }
      const list = cells.get(cell)
      if (list) list.push(placement)
      else cells.set(cell, [placement])
    }
    const place = (path: string, cells: Map<number, Placement[]>) => void loader.setPlacements(path, cells)
    for (const [path, { cells }] of [...this.shown]) {
      if (hasMore || wanted.has(path)) continue
      this.shown.delete(path)
      place(path, new Map(cells.map((cell) => [cell, []])))
    }
    for (const [path, cells] of wanted) {
      const places = [...cells.values()].flatMap((list) => list.map((x) => x.matrix.join())).sort().join('|')
      const before = this.shown.get(path)
      if (before?.places === places) continue
      this.shown.set(path, { cells: [...cells.keys()], places })
      for (const cell of before?.cells ?? []) if (!cells.has(cell)) cells.set(cell, [])
      place(path, cells)
    }
  }

  dispose() {
    this.floor.geometry.dispose()
    ;(this.floor.material as THREE.Material).dispose()
  }
}
