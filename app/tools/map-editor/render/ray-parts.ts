import * as THREE from 'three'
import type { Shape } from '../../control-panel/map3d/render/shapes'

type Parts = Shape['parts']

const inverse = new THREE.Matrix4()
const own = new THREE.Ray()
const box = new THREE.Box3()
const center = new THREE.Vector3()
const [a, b, c] = [new THREE.Vector3(), new THREE.Vector3(), new THREE.Vector3()]
const hit = new THREE.Vector3()

/** Every place where a ray goes through the parts. The ray is in the space of the whole, and `hit` in that of the part until the next one. */
function* hitsOf(ray: THREE.Ray, parts: Parts) {
  for (const { matrix, mesh } of parts) {
    own.copy(ray).applyMatrix4(inverse.copy(matrix).invert())
    box.setFromCenterAndSize(center.fromArray(mesh.boundsCenter), a.fromArray(mesh.boundsExtent).multiplyScalar(2)).expandByScalar(0.02)
    if (!own.intersectsBox(box)) continue
    const { positions, indices } = mesh
    for (let i = 0; i < indices.length; i += 3) {
      a.fromArray(positions, indices[i] * 3)
      b.fromArray(positions, indices[i + 1] * 3)
      c.fromArray(positions, indices[i + 2] * 3)
      if (own.intersectTriangle(a, b, c, false, hit)) yield matrix
    }
  }
}

/** How far the nearest place the ray goes through the parts is from the point, in metres. */
export function missOf(ray: THREE.Ray, parts: Parts, matrix: THREE.Matrix4, point: THREE.Vector3) {
  let best = Infinity
  for (const part of hitsOf(ray, parts)) best = Math.min(best, hit.applyMatrix4(part).applyMatrix4(matrix).distanceTo(point))
  return best
}

/** Where a ray first gets to one of the parts, and the way that looks there. `matrix` is where the whole of them is, and the ray in its space. */
export function firstHit(ray: THREE.Ray, parts: Parts, matrix: THREE.Matrix4, eye: THREE.Vector3) {
  let best: { far: number; point: THREE.Vector3; normal: THREE.Vector3 } | null = null
  for (const part of hitsOf(ray, parts)) {
    const point = hit.clone().applyMatrix4(part).applyMatrix4(matrix)
    const far = point.distanceTo(eye)
    if (best && far >= best.far) continue
    const [p, q, r] = [a, b, c].map((x) => x.clone().applyMatrix4(part).applyMatrix4(matrix))
    const normal = q.sub(p).cross(r.sub(p)).normalize()
    best = { far, point, normal: normal.dot(eye.clone().sub(point)) < 0 ? normal.negate() : normal }
  }
  return best
}
