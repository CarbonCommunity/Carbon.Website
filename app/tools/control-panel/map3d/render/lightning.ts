import * as THREE from 'three'
import type { Strike } from './weather'

/** Its picture has three of them next to each other. */
export const LIGHTNING_LOOK = 'assets/content/effects/weather/lightning/lightningbolt.mat'
/** From below the clouds down into the ground (m). */
const TOP = 1500
const BOTTOM = -40
const GLOW = 60

const VERTEX = /* glsl */ `
varying vec2 vUv;
void main() {
  vUv = uv;
  gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
}`

const FRAGMENT = /* glsl */ `
uniform sampler2D map;
uniform float hasMap;
uniform float light;
uniform float number;
uniform float haze;
varying vec2 vUv;
float chance(float n) { return fract(sin(n * 127.1 + number * 31.7) * 43758.5453); }
float bent(float y, float size) {
  float at = y * size;
  return mix(chance(floor(at) + size), chance(floor(at) + 1.0 + size), fract(at)) - 0.5;
}
void main() {
  float bolt;
  if (hasMap > 0.5) bolt = texture2D(map, vec2((vUv.x + mod(number, 3.0)) / 3.0, vUv.y)).r;
  else {
    float x = vUv.x - 0.5 - bent(vUv.y, 5.0) * 0.4 - bent(vUv.y, 17.0) * 0.14 - bent(vUv.y, 51.0) * 0.05;
    bolt = exp(-abs(x) * 90.0) + 0.25 * exp(-abs(x) * 14.0);
  }
  // Out of the clouds, and paler with all the rain in between.
  bolt *= smoothstep(1.0, 0.85, vUv.y) * haze;
  gl_FragColor = vec4(vec3(0.78, 0.84, 1.0) * bolt * light * ${GLOW.toFixed(1)}, 1.0);
}`

/** A bolt from the clouds to the ground, for as long as it lasts. */
export class Lightning {
  readonly mesh: THREE.Mesh<THREE.PlaneGeometry, THREE.ShaderMaterial>
  private shown = NaN

  constructor() {
    const geometry = new THREE.PlaneGeometry(1, 1).translate(0, 0.5, 0)
    this.mesh = new THREE.Mesh(
      geometry,
      new THREE.ShaderMaterial({
        vertexShader: VERTEX,
        fragmentShader: FRAGMENT,
        uniforms: { map: { value: null }, hasMap: { value: 0 }, light: { value: 0 }, number: { value: 0 }, haze: { value: 1 } },
        transparent: true,
        depthWrite: false,
        blending: THREE.AdditiveBlending,
        side: THREE.DoubleSide,
      })
    )
    this.mesh.name = 'Lightning'
    this.mesh.frustumCulled = false
    this.mesh.visible = false
    this.mesh.renderOrder = 1900
  }

  setLook(texture: THREE.Texture | null) {
    const { map, hasMap } = this.mesh.material.uniforms
    map.value?.dispose()
    map.value = texture
    hasMap.value = texture ? 1 : 0
  }

  update(strike: Strike | null, camera: THREE.Vector3) {
    const { mesh } = this
    mesh.visible = !!strike?.hasBolt && camera.y < TOP
    if (!strike || !mesh.visible) return
    // It stays where it struck while the camera moves on.
    if (strike.id !== this.shown) {
      this.shown = strike.id
      mesh.position.set(camera.x + Math.cos(strike.angle) * strike.distance, BOTTOM, camera.z + Math.sin(strike.angle) * strike.distance)
      mesh.scale.set((TOP - BOTTOM) * 0.36, TOP - BOTTOM, 1)
    }
    mesh.rotation.y = Math.atan2(camera.x - mesh.position.x, camera.z - mesh.position.z)
    const { light, number, haze } = mesh.material.uniforms
    light.value = strike.light
    number.value = Math.abs(strike.id) % 97
    haze.value = Math.exp(-strike.distance / 4000)
  }

  dispose() {
    this.setLook(null)
    this.mesh.geometry.dispose()
    this.mesh.material.dispose()
  }
}
