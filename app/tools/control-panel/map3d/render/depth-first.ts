import * as THREE from 'three'
import { FADE_FRAGMENT, FADE_FRAGMENT_DECLS, FADE_VERTEX, FADE_VERTEX_DECLS } from '../../../rust-files/render/fade'

/** Comes before everything else that is solid. */
const ORDER = -5
/** How far its depth is behind the real one, as another program may get to a slightly other place for the same corner. */
const BEHIND = 4
const BEHIND_STEEP = 0.1

/** Moved by the wind, or with holes in them: only their own shader knows where they are. */
const isElsewhere = ({ defines }: THREE.Material) => defines?.RUST_WIND !== undefined || defines?.RUST_CABLE !== undefined || defines?.RUST_DECAL !== undefined

const keepDepth: THREE.Object3D['onBeforeRender'] = (_renderer, _scene, _camera, _geometry, material) => {
  material.depthWrite = false
}
const writeDepth: THREE.Object3D['onAfterRender'] = (_renderer, _scene, _camera, _geometry, material) => {
  material.depthWrite = true
}
const nothing = () => {}

/**
 * Draws just how far away solid things are, before they are drawn for real. Walls behind walls then cost next to nothing:
 * a big base has a dozen of them in every place of the picture, and each would work out its light and all of its textures.
 *
 * What was in here doesn't write its depth again. Its shader can leave out pixels (see fade.ts), and graphics cards only
 * skip what is hidden before they run such a shader when it has no depth to write.
 */
export class DepthFirst {
  private readonly materials = new Map<THREE.Side, THREE.ShaderMaterial>()

  constructor(private readonly isReversed: boolean) {}

  canHave(material: THREE.Material) {
    return material.visible && material.depthWrite && material.depthTest && !material.transparent && !material.alphaTest && !material.alphaToCoverage && !isElsewhere(material)
  }

  /** Shares its geometry with the object it is for. */
  create({ geometry, material }: THREE.InstancedMesh) {
    const object = new THREE.InstancedMesh(geometry, this.material((material as THREE.Material).side), 0)
    object.renderOrder = ORDER
    return object
  }

  /** `first` is drawn before `object` from now on, and as often and in the same places. */
  use(first: THREE.InstancedMesh, object: THREE.InstancedMesh) {
    first.instanceMatrix = object.instanceMatrix
    first.count = object.count
    object.onBeforeRender = keepDepth
    object.onAfterRender = writeDepth
  }

  /** The object is drawn on its own. */
  leave(object: THREE.InstancedMesh) {
    object.onBeforeRender = object.onAfterRender = nothing
  }

  private material(side: THREE.Side) {
    let material = this.materials.get(side)
    if (!material) {
      material = new THREE.ShaderMaterial({
        name: 'Depth first',
        vertexShader: `
          #include <common>
          ${FADE_VERTEX_DECLS}
          void main() {
            #include <begin_vertex>
            #include <project_vertex>
            ${FADE_VERTEX}
          }`,
        fragmentShader: `${FADE_FRAGMENT_DECLS} void main() { ${FADE_FRAGMENT} gl_FragColor = vec4( 0.0 ); }`,
        side,
        colorWrite: false,
        polygonOffset: true,
        polygonOffsetFactor: BEHIND_STEEP,
        // three.js only turns the factor around for a reversed depth.
        polygonOffsetUnits: this.isReversed ? -BEHIND : BEHIND,
      })
      material.forceSinglePass = true
      this.materials.set(side, material)
    }
    return material
  }

  dispose() {
    for (const material of this.materials.values()) material.dispose()
    this.materials.clear()
  }
}
