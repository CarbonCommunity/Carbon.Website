import * as THREE from 'three'

/** Shadows of things out of the picture are followed this far (m), in so many steps. */
const SHADOW_FALL = 1500
const FALL_STEPS = 12

/** So many places stand for a whole move. */
const MOST = 16

/**
 * Where the camera is going to be in a scene, in Unity space. For pictures and videos everything goes by how close it
 * comes to any of that, instead of by where the camera is right now: then nothing appears, goes or changes on the way.
 */
export class Stage {
  private readonly places: number[] = []
  /** No part of the way is farther from one of the places than this (m). */
  private readonly lead: number

  private readonly sphere = new THREE.Sphere()

  /** `path` are places along the way, close to each other, and `views` what the camera sees at some of them (Unity space). `focus` is what is looked at (three.js space), `shadows` how far around it everything counts (m), `sun` is where the light comes from (Unity space), and `focal` how many pixels a metre takes up from a metre away. */
  constructor(
    path: [number, number, number][],
    readonly focus: THREE.Vector3,
    readonly shadows: number,
    private readonly views: THREE.Frustum[],
    private readonly sun: () => THREE.Vector3,
    readonly focal: number
  ) {
    const step = Math.max(1, (path.length - 1) / (MOST - 1))
    for (let at = 0; at < path.length; at += step) this.places.push(...path[Math.round(at)])
    this.places.push(...path.at(-1)!)
    this.lead = 0
    this.lead = path.reduce((most, x) => Math.max(most, this.distance(...x)), 0)
  }

  distance(x: number, y: number, z: number) {
    return this.boxDistance(x, y, z, x, y, z)
  }

  boxDistance(minX: number, minY: number, minZ: number, maxX: number, maxY: number, maxZ: number) {
    const { places } = this
    let best = Infinity
    for (let i = 0; i < places.length; i += 3) {
      const x = places[i]
      const y = places[i + 1]
      const z = places[i + 2]
      const dx = x < minX ? minX - x : x > maxX ? x - maxX : 0
      const dy = y < minY ? minY - y : y > maxY ? y - maxY : 0
      const dz = z < minZ ? minZ - z : z > maxZ ? z - maxZ : 0
      best = Math.min(best, dx * dx + dy * dy + dz * dz)
    }
    return Math.max(0, Math.sqrt(best) - this.lead)
  }

  /** Whether any of a box (and this far around it) is ever in the picture, or close enough to throw a shadow into it. */
  sees(min: THREE.Vector3, max: THREE.Vector3, extent: number) {
    if (this.boxDistance(min.x, min.y, min.z, max.x, max.y, max.z) - extent < this.shadows * 1.5) return true
    const { sphere } = this
    sphere.center.addVectors(min, max).multiplyScalar(0.5)
    sphere.radius = min.distanceTo(max) / 2 + extent + 20
    if (this.views.some((x) => x.intersectsSphere(sphere))) return true
    // Its shadow falls away from the sun, the farther the lower that is.
    const sun = this.sun()
    if (sun.y < 0.02) return false
    const fall = Math.min(SHADOW_FALL, (max.y - min.y + extent) / sun.y)
    const steps = Math.min(FALL_STEPS, Math.ceil(fall / sphere.radius))
    for (let i = 0; i < steps; i++) {
      sphere.center.addScaledVector(sun, -fall / steps)
      if (this.views.some((x) => x.intersectsSphere(sphere))) return true
    }
    return false
  }

  /** The box around all of it, on the ground. */
  get area() {
    const { places, lead } = this
    const area = { minX: Infinity, minZ: Infinity, maxX: -Infinity, maxZ: -Infinity }
    for (let i = 0; i < places.length; i += 3) {
      area.minX = Math.min(area.minX, places[i] - lead)
      area.maxX = Math.max(area.maxX, places[i] + lead)
      area.minZ = Math.min(area.minZ, places[i + 2] - lead)
      area.maxZ = Math.max(area.maxZ, places[i + 2] + lead)
    }
    return area
  }
}
