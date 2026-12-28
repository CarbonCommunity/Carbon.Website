import * as THREE from 'three'

/** How much of a guide covers what is behind it: seen straight on, and where it turns away. */
const COVER = [0.55, 0.9].map((x) => x.toFixed(2))
/** How much of its own look gives way to its color. */
const TINT = 0.68
const GOOD = new THREE.Color('#1f7fe0')
const BAD = new THREE.Color('#e02c14')

const GUIDE = /* glsl */ `
{
  float guideEdge = pow( 1.0 - abs( dot( normalize( vViewPosition ), normal ) ), 2.0 );
  gl_FragColor = vec4( mix( gl_FragColor.rgb, linearToOutputTexel( vec4( guideColor, 1.0 ) ).rgb, guideTint ), mix( ${COVER[0]}, ${COVER[1]}, guideEdge ) );
}
`

/** A see-through look for the block that is about to be placed: its own materials in the blue of the game, or in red where it can't go. */
export class GuideLook {
  private readonly uniforms = { guideColor: { value: GOOD }, guideTint: { value: TINT } }

  set isGood(isGood: boolean) {
    this.uniforms.guideColor.value = isGood ? GOOD : BAD
    this.uniforms.guideTint.value = isGood ? TINT : 0.8
  }

  /** A copy of a material of the map, which itself stays as it is. */
  readonly over = (own: THREE.Material) => {
    const guide = own.clone()
    guide.transparent = true
    guide.depthWrite = false
    guide.customProgramCacheKey = () => `guide:${own.customProgramCacheKey()}`
    guide.onBeforeCompile = (shader, renderer) => {
      own.onBeforeCompile(shader, renderer)
      Object.assign(shader.uniforms, this.uniforms)
      shader.fragmentShader = shader.fragmentShader
        .replace('void main() {', 'uniform vec3 guideColor;\nuniform float guideTint;\nvoid main() {')
        .replace('#include <dithering_fragment>', `#include <dithering_fragment>\n${GUIDE}`)
    }
    return guide
  }
}

/** Marks how far away the front of a part is, so that nothing of its inside and back shows through it. */
export function frontOf(part: THREE.InstancedMesh) {
  const depthOnly = (guide: THREE.Material) => {
    const material = guide.clone()
    material.customProgramCacheKey = guide.customProgramCacheKey
    material.onBeforeCompile = guide.onBeforeCompile
    material.colorWrite = false
    material.depthWrite = true
    return material
  }
  const front = new THREE.InstancedMesh(part.geometry, Array.isArray(part.material) ? part.material.map(depthOnly) : depthOnly(part.material), 1)
  front.instanceMatrix.copy(part.instanceMatrix)
  front.matrixAutoUpdate = false
  front.frustumCulled = false
  return front
}
