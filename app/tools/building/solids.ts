import { Matrix4, Quaternion, Vector3 } from 'three'
import type { AssetClient } from '../rust-files/client'
import type { MeshData } from '../rust-files/unity/mesh'
import type { Solid } from './solid'

/** What blocks are solid with, read once somebody asks for it. */
export class Solids {
  private readonly known = new Map<string, Solid | null>()
  private readonly meshes = new Map<string, Promise<MeshData | null>>()
  /** Goes up with each that was read. */
  version = 0

  constructor(readonly client: AssetClient) {}

  /** By the name of its model, with its skin. Null while it is being read. */
  get(look: string) {
    const known = this.known.get(look)
    if (known !== undefined) return known
    this.known.set(look, null)
    void this.read(look).then((solid) => {
      this.known.set(look, solid)
      this.version++
    }, () => this.known.delete(look))
    return null
  }

  private mesh(key: string) {
    let mesh = this.meshes.get(key)
    if (!mesh) this.meshes.set(key, (mesh = this.client.mesh(key).catch(() => null)))
    return mesh
  }

  private async read(look: string): Promise<Solid> {
    const template = await this.client.prefab(look)
    const boxes: Solid['boxes'] = []
    const triangles: number[] = []
    const [at, turn, size, corner] = [new Vector3(), new Quaternion(), new Vector3(), new Vector3()]
    for (const { kind, mesh: key, matrix, isLoose } of template?.colliders ?? []) {
      if (isLoose) continue
      const place = new Matrix4().fromArray(matrix)
      if (kind === 'box') {
        place.decompose(at, turn, size)
        boxes.push({ center: at.toArray(), rotation: [turn.x, turn.y, turn.z, turn.w], half: [Math.abs(size.x) / 2, Math.abs(size.y) / 2, Math.abs(size.z) / 2] })
      } else if (kind === 'mesh' && key) {
        const mesh = await this.mesh(key)
        for (const i of mesh?.indices ?? []) triangles.push(...corner.fromArray(mesh!.positions, i * 3).applyMatrix4(place).toArray())
      }
    }
    return { boxes, triangles: new Float32Array(triangles) }
  }
}
