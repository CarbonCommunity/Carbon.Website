import * as THREE from 'three'
import type { ShadowView } from './prop-renderer'

/** How far the picture reaches from the camera to each side (m), and its pixels per side. */
const REACH = 40
const SIZE = 1024
/** How far above and below the camera things are in it (m). */
const DEPTH = 120
/** The camera may move this far (m) before it is drawn again, and this often (ms) at most. */
const SLACK = 8
const PAUSE = 100
/** What was loaded or changed meanwhile is looked for this often (ms). */
const NEWS = 500
/** The most it leans with the wind, sideways for each metre down: further, it would rain into every room. */
const STEEPEST = 0.8

const CELLS = 64
/** Cells of the water's height (m). */
const CELL = 1.25
const NO_WATER = -1e5

/**
 * All that rain lands on around the camera: a picture of its depth, seen from where the rain comes from, as shadows have
 * one from the sun. Roofs, cars, rocks and leaves are in it just as they are drawn. Water isn't, so that has heights of its own.
 */
export class RainCover {
  private readonly light = new THREE.DirectionalLight()
  private readonly water = new Float32Array(CELLS * CELLS)
  private readonly waterTexture = new THREE.DataTexture(this.water, CELLS, CELLS, THREE.RedFormat, THREE.FloatType)
  private readonly places = new Int32Array(CELLS * CELLS * 2).fill(-(2 ** 31))
  private next = 0
  private readonly center = new THREE.Vector3(Infinity, 0, 0)
  private readonly sky = new THREE.Vector3(0, 1, 0)
  private readonly wanted = new THREE.Vector3()
  private version = -1
  private drawnAt = 0
  readonly uniforms = {
    tRain: { value: null as THREE.Texture | null },
    toRain: { value: new THREE.Matrix4() },
    fromRain: { value: new THREE.Matrix4() },
    /** Across what falls, and towards where it comes from. */
    rainRight: { value: new THREE.Vector3(1, 0, 0) },
    rainUp: { value: new THREE.Vector3(0, 0, 1) },
    rainSky: { value: new THREE.Vector3(0, 1, 0) },
    /** Metres for all of its depth, less than 0 where the depth of what is near is larger. 0 until there is a picture. */
    rainDepth: { value: 0 },
    tWater: { value: this.waterTexture },
  }
  /** Whose things belong in the picture, in Unity space. */
  readonly view: ShadowView = { center: new THREE.Vector3(), direction: new THREE.Vector3(0, 1, 0), radius: REACH, camera: new THREE.Vector3(), isKept: false }

  /** `waterAt` is how high the water is at a place in Unity space, or null where there is none. */
  constructor(private readonly waterAt: (x: number, z: number) => number | null) {
    const { shadow, target } = this.light
    this.light.name = 'Rain'
    this.light.matrixAutoUpdate = target.matrixAutoUpdate = false
    shadow.autoUpdate = false
    shadow.mapSize.setScalar(SIZE)
    // Mirrored: shadows are drawn with the back of things, and rain lands on the front.
    Object.assign(shadow.camera, { left: REACH, right: -REACH, top: REACH, bottom: -REACH, near: 0, far: DEPTH * 2 })
    shadow.camera.up.set(0, 0, 1)
  }

  /** Whether the picture has to be drawn. `way` is where things fall to (three.js space). */
  isDue(camera: THREE.Vector3, way: THREE.Vector3, version: number, isPatient: boolean) {
    const { wanted } = this
    const down = Math.max(0.1, -way.y)
    const aside = Math.hypot(way.x, way.z) / down
    const lean = aside > STEEPEST ? STEEPEST / aside : 1
    wanted.set((-way.x / down) * lean, 1, (-way.z / down) * lean).normalize()
    this.findWater(camera)
    const passed = performance.now() - this.drawnAt
    if (this.uniforms.rainDepth.value && !isPatient && passed < PAUSE) return false
    return camera.distanceTo(this.center) > SLACK || wanted.dot(this.sky) < 0.998 || (version !== this.version && (isPatient || passed > NEWS))
  }

  /** Has it drawn from where the camera is now. `draw` draws what casts a light's shadows. */
  draw(camera: THREE.Vector3, version: number, isReversed: boolean, draw: (light: THREE.DirectionalLight) => void) {
    const { light, center, sky, uniforms } = this
    const { shadow } = light
    center.copy(camera)
    sky.copy(this.wanted)
    this.version = version
    this.drawnAt = performance.now()
    light.matrixWorld.makeTranslation(center.x + sky.x * DEPTH, center.y + sky.y * DEPTH, center.z + sky.z * DEPTH)
    light.target.matrixWorld.makeTranslation(center.x, center.y, center.z)
    if (!shadow.map) {
      const depthTexture = new THREE.DepthTexture(SIZE, SIZE, THREE.FloatType)
      shadow.map = new THREE.WebGLRenderTarget(SIZE, SIZE, { format: THREE.RedFormat, depthTexture })
      uniforms.tRain.value = depthTexture
      Object.assign(shadow.camera, { _reversedDepth: isReversed })
      shadow.camera.updateProjectionMatrix()
    }
    shadow.needsUpdate = true
    draw(light)
    uniforms.toRain.value.copy(shadow.matrix)
    uniforms.fromRain.value.copy(shadow.matrix).invert()
    uniforms.rainRight.value.setFromMatrixColumn(shadow.camera.matrixWorld, 0)
    uniforms.rainUp.value.setFromMatrixColumn(shadow.camera.matrixWorld, 1)
    uniforms.rainSky.value.copy(sky)
    uniforms.rainDepth.value = isReversed ? -DEPTH * 2 : DEPTH * 2
  }

  /** Before draw(): what to gather for it. */
  viewFrom(camera: THREE.Vector3) {
    const { view, wanted } = this
    view.center.set(camera.x, camera.y, -camera.z)
    view.camera.copy(view.center)
    view.direction.set(wanted.x, wanted.y, -wanted.z)
    return view
  }

  private findWater(camera: THREE.Vector3) {
    const x0 = Math.floor(camera.x / CELL) - CELLS / 2
    const z0 = Math.floor(camera.z / CELL) - CELLS / 2
    let isNew = false
    for (let i = 0; i < CELLS * CELLS; i++) {
      const column = i % CELLS
      const row = (i - column) / CELLS
      // A square that moves along: each cell keeps its place while it is in reach.
      const x = x0 + ((((column - x0) % CELLS) + CELLS) % CELLS)
      const z = z0 + ((((row - z0) % CELLS) + CELLS) % CELLS)
      // All of them over and over, as land and rivers can change.
      const isTurn = (i - this.next + CELLS * CELLS) % (CELLS * CELLS) < CELLS
      if (!isTurn && this.places[i * 2] === x && this.places[i * 2 + 1] === z) continue
      this.places[i * 2] = x
      this.places[i * 2 + 1] = z
      const height = this.waterAt((x + 0.5) * CELL, -(z + 0.5) * CELL) ?? NO_WATER
      isNew ||= Math.abs(this.water[i] - height) > 0.01
      this.water[i] = height
    }
    this.next = (this.next + CELLS) % (CELLS * CELLS)
    if (isNew) this.waterTexture.needsUpdate = true
  }

  dispose() {
    this.light.shadow.map?.depthTexture?.dispose()
    this.light.dispose()
    this.waterTexture.dispose()
  }
}

/** All places are in three.js space. */
export const COVER_GLSL = /* glsl */ `
uniform highp sampler2D tRain;
uniform highp sampler2D tWater;
uniform mat4 toRain;
uniform mat4 fromRain;
uniform vec3 rainRight;
uniform vec3 rainUp;
uniform vec3 rainSky;
uniform float rainDepth;
const float RAIN_SIZE = ${SIZE.toFixed(1)};
bool isInRain(vec2 uv) {
  return rainDepth != 0.0 && uv == clamp(uv, 0.003, 0.997);
}
float waterHeight(vec2 at) {
  return texelFetch(tWater, ivec2(mod(floor(at / ${CELL.toFixed(2)}), ${CELLS.toFixed(1)})), 0).r;
}
/** Whether rain gets there: nothing is in its way, and it isn't under water. */
bool isOpen(vec3 at) {
  if (at.y < waterHeight(at.xz)) return false;
  vec3 seen = (toRain * vec4(at, 1.0)).xyz;
  return !isInRain(seen.xy) || (texelFetch(tRain, ivec2(seen.xy * RAIN_SIZE), 0).r - seen.z) * rainDepth > 0.0;
}
vec3 rainSpot(ivec2 pixel) {
  return (fromRain * vec4((vec2(pixel) + 0.5) / RAIN_SIZE, texelFetch(tRain, pixel, 0).r, 1.0)).xyz;
}
/** Where a drop that comes through a place lands, and which way that faces. */
bool findLanding(vec3 through, out vec3 at, out vec3 normal) {
  vec2 uv = (toRain * vec4(through, 1.0)).xy;
  if (!isInRain(uv)) return false;
  ivec2 pixel = ivec2(uv * RAIN_SIZE);
  float depth = texelFetch(tRain, pixel, 0).r;
  // Nothing there at all.
  if (depth <= 0.0 || depth >= 1.0) return false;
  at = rainSpot(pixel);
  // Of the pixels on both sides the closer one, as the other may be on something else.
  vec3 a = rainSpot(pixel + ivec2(1, 0)) - at;
  vec3 b = at - rainSpot(pixel - ivec2(1, 0));
  vec3 across = dot(a, a) < dot(b, b) ? a : b;
  a = rainSpot(pixel + ivec2(0, 1)) - at;
  b = at - rainSpot(pixel - ivec2(0, 1));
  vec3 along = dot(a, a) < dot(b, b) ? a : b;
  normal = normalize(cross(across, along));
  if (dot(normal, rainSky) < 0.0) normal = -normal;
  return at.y > waterHeight(at.xz);
}
`
