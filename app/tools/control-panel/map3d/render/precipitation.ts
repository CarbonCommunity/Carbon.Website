import * as THREE from 'three'
import { COVER_GLSL, COVER_REACH, type RainCover } from './rain-cover'
import type { WeatherState } from './weather'

/** The most a drop's streak grows while the camera flies (m/s). */
const FASTEST = 30
/** Kinds of drops and flakes that differ in speed. */
const PACES = [0.8, 0.95, 1.1, 1.25]
/** Clouds are up there (m): nothing falls above them. */
const CLOUDS = 1500

const SEEDS = /* glsl */ `
attribute vec4 seed;
uniform vec3 box;
uniform vec3 moved[4];
uniform float amount;
uniform float height; // of one pixel at a distance of 1
${COVER_GLSL}
// Where one is now: they fill a box around the camera, and whoever leaves it on one side comes in on the other.
vec3 placeOf(vec4 seed, vec3 at) {
  int pace = int(seed.w * 4.0);
  vec3 from = cameraPosition - box * 0.5;
  return from + mod(seed.xyz * box + moved[pace] + at - from, box);
}
// Nothing pops in or out at the sides.
float edge(vec3 at) {
  vec3 off = abs(at - cameraPosition) / (box * 0.5);
  return 1.0 - smoothstep(0.75, 1.0, max(off.x, max(off.y, off.z)));
}
`

const BEHIND = /* glsl */ `
uniform sampler2D tDepth;
uniform vec4 unproject;
varying float vFar;
// How much of it is in front of what stands there. Wide things sink into that softly.
float inFront(float soft) {
  float far = min(unproject.w / max(texelFetch(tDepth, ivec2(gl_FragCoord.xy), 0).r + unproject.z, 1e-6), 1e5);
  return clamp((far - vFar) / soft, 0.0, 1.0);
}
`

const DROP_VERTEX = /* glsl */ `
${SEEDS}
uniform vec3 way; // a drop's own, less the camera's (m/s)
uniform vec4 look; // width, how long it is drawn (s), and how much of it shows
varying float vFar;
varying vec2 vUv;
varying float vShown;
void main() {
  vUv = uv;
  vec3 at = placeOf(seed, vec3(0.0));
  float far = distance(at, cameraPosition);
  bool isIn = seed.w * 4.0 - floor(seed.w * 4.0) < amount && coverOf(at.xz).z < at.y;
  // Never thinner than a pixel, only fainter.
  float width = look.x * (0.8 + 0.4 * seed.x);
  float least = far * height * 1.1;
  vShown = isIn ? look.z * (0.6 + 0.4 * seed.y) * min(1.0, width / least) * edge(at) * smoothstep(0.3, 1.2, far) : 0.0;
  vec3 along = way * look.y;
  vec3 side = normalize(cross(along, at - cameraPosition) + 1e-5) * max(width, least);
  vec3 p = at + along * (uv.y - 0.5) + side * (uv.x - 0.5);
  gl_Position = vShown > 0.0 ? projectionMatrix * viewMatrix * vec4(p, 1.0) : vec4(2.0, 2.0, 2.0, 1.0);
  vFar = gl_Position.w;
}`

const DROP_FRAGMENT = /* glsl */ `
${BEHIND}
uniform vec3 light;
varying vec2 vUv;
varying float vShown;
void main() {
  float across = 1.0 - abs(vUv.x * 2.0 - 1.0);
  float along = smoothstep(0.0, 0.25, vUv.y) * (1.0 - smoothstep(0.55, 1.0, vUv.y));
  gl_FragColor = vec4(light, vShown * across * along * inFront(0.02));
}`

/** Each one shows where a drop landed, and then where the next one does. */
const SPLASH_VERTEX = /* glsl */ `
${SEEDS}
uniform float time;
varying vec2 vUv;
varying float vShown;
varying float vFar;
varying float vAge;
void main() {
  float turn = time / mix(0.14, 0.26, seed.x) + seed.y * 60.0;
  float number = floor(turn);
  vAge = turn - number;
  vec2 chance = fract(sin(number * vec2(12.9898, 78.233) + seed.zw * 311.7) * 43758.5453);
  // More of them close by, where they are seen.
  float far = ${COVER_REACH.toFixed(2)} * pow(chance.x, 0.8);
  vec4 land = coverOf(cameraPosition.xz + far * vec2(cos(chance.y * 6.2832), sin(chance.y * 6.2832)));
  vec3 at = vec3(land.x, land.z, land.y);
  float size = mix(0.08, 0.22, seed.z);
  vShown = land.w > 0.5 && seed.w < amount ? mix(0.12, 0.34, seed.y) * (1.0 - smoothstep(0.6, 1.0, far / ${COVER_REACH.toFixed(2)})) : 0.0;
  vUv = uv;
  vec3 right = vec3(viewMatrix[0].x, viewMatrix[1].x, viewMatrix[2].x);
  vec3 up = normalize(mix(vec3(0.0, 1.0, 0.0), vec3(viewMatrix[0].y, viewMatrix[1].y, viewMatrix[2].y), 0.35));
  vec3 p = at + (right * (uv.x - 0.5) + up * (uv.y - 0.3)) * size;
  gl_Position = vShown > 0.0 ? projectionMatrix * viewMatrix * vec4(p, 1.0) : vec4(2.0, 2.0, 2.0, 1.0);
  vFar = gl_Position.w;
}`

const SPLASH_FRAGMENT = /* glsl */ `
${BEHIND}
uniform vec3 light;
uniform sampler2D map;
uniform float hasMap;
varying vec2 vUv;
varying float vShown;
varying float vAge;
void main() {
  float shape;
  if (hasMap > 0.5) {
    // 4 by 4 pictures, from the top left on.
    float frame = floor(vAge * 16.0);
    shape = texture2D(map, (vec2(mod(frame, 4.0), 3.0 - floor(frame / 4.0)) + vUv) / 4.0).a;
  } else {
    vec2 p = vUv - vec2(0.5, 0.3);
    float ring = length(p * vec2(1.0, 1.6)) - vAge * 0.4;
    shape = exp(-ring * ring * 900.0) * step(-0.02, p.y) * (0.5 + 0.5 * sin(atan(p.y, p.x) * 11.0));
  }
  gl_FragColor = vec4(light, shape * vShown * (1.0 - vAge * vAge) * inFront(0.05));
}`

/** Flakes, and wide thin puffs of them or of dust. */
const FLAKE_VERTEX = /* glsl */ `
${SEEDS}
uniform float time;
uniform vec4 look; // smallest, largest, how far it sways, and how much of it shows
uniform float tiles;
uniform float softness; // closer than this (m) they fade
varying float vFar;
varying vec2 vUv;
varying float vShown;
void main() {
  float turn = seed.x * 40.0;
  vec3 sway = vec3(sin(time * 0.9 + turn), 0.4 * sin(time * 1.3 + turn * 1.7), cos(time * 0.7 + turn * 2.3)) * look.z;
  vec3 at = placeOf(seed, sway);
  float far = distance(at, cameraPosition);
  float size = mix(look.x, look.y, seed.y);
  float least = far * height * 2.4;
  bool isIn = seed.w * 4.0 - floor(seed.w * 4.0) < amount && coverOf(at.xz).z < at.y;
  float share = min(1.0, size / least);
  vShown = isIn ? look.w * (0.5 + 0.5 * seed.z) * share * share * edge(at) * smoothstep(softness * 0.3, softness, far) : 0.0;
  size = max(size, least);
  float angle = seed.z * 6.2832 + time * (seed.x - 0.5) * (softness > 1.5 ? 0.15 : 1.5);
  vec2 corner = mat2(cos(angle), sin(angle), -sin(angle), cos(angle)) * (uv - 0.5) * size;
  float tile = floor(seed.x * tiles * tiles);
  vUv = (vec2(mod(tile, tiles), floor(tile / tiles)) + uv) / tiles;
  vec4 view = viewMatrix * vec4(at, 1.0);
  view.xy += corner;
  gl_Position = vShown > 0.0 ? projectionMatrix * view : vec4(2.0, 2.0, 2.0, 1.0);
  vFar = gl_Position.w;
}`

const FLAKE_FRAGMENT = /* glsl */ `
uniform float softness;
${BEHIND}
uniform vec3 light;
uniform sampler2D map;
uniform float hasMap;
uniform float tiles;
varying vec2 vUv;
varying float vShown;
void main() {
  float shape;
  if (hasMap > 0.5) shape = texture2D(map, vUv).a;
  else {
    float off = length(fract(vUv * tiles) - 0.5) * 2.0;
    shape = pow(max(1.0 - off, 0.0), 1.5);
  }
  gl_FragColor = vec4(light, shape * vShown * inFront(min(softness * 0.25, 1.5)));
}`

const WEATHER_TEXTURES = 'assets/content/effects/weather/'
/** The game's materials whose pictures are used. */
export const PRECIPITATION_LOOKS = {
  splash: `${WEATHER_TEXTURES}rain/vfx_rain_splash.mat`,
  flake: `${WEATHER_TEXTURES}snow/vfx_snowflakes.mat`,
  puff: `${WEATHER_TEXTURES}snow/vfx_snowvolume.mat`,
  dust: `${WEATHER_TEXTURES}dust/vfx_dust.mat`,
} as const
export type PrecipitationLooks = Partial<Record<keyof typeof PRECIPITATION_LOOKS, THREE.Texture>>

interface Layer {
  mesh: THREE.Mesh<THREE.InstancedBufferGeometry, THREE.ShaderMaterial>
  picture?: keyof PrecipitationLooks
  /** How fast it falls and how much of the wind it takes along (m/s). */
  falls: number
  carried: number
  /** How much of it there is, 0 to 1. */
  amount: (weather: WeatherState, fall: { rain: number; snow: number }) => number
  isDust?: boolean
  /** Whiter than the air, or it isn't seen in front of snow. */
  isSnow?: boolean
  moved: THREE.Vector3[]
}

const quad = (count: number, random: () => number) => {
  const geometry = new THREE.InstancedBufferGeometry()
  geometry.setAttribute('position', new THREE.Float32BufferAttribute([0, 0, 0, 1, 0, 0, 1, 1, 0, 0, 1, 0], 3))
  geometry.setAttribute('uv', new THREE.Float32BufferAttribute([0, 0, 1, 0, 1, 1, 0, 1], 2))
  geometry.setIndex([0, 1, 2, 0, 2, 3])
  const seeds = Float32Array.from({ length: count * 4 }, random)
  geometry.setAttribute('seed', new THREE.InstancedBufferAttribute(seeds, 4))
  geometry.instanceCount = count
  return geometry
}

/**
 * Rain with its splashes, snow and dust around the camera. All of it is worked out on the graphics card, from the time
 * alone: the same moment always looks the same. Sizes and speeds are those of the game's own effects (pfx_rain, pfx_snow, pfx_sandstorm2).
 */
export class Precipitation {
  /** Drawn over the finished one. */
  readonly scene = new THREE.Scene()
  /** Whether there is anything to draw in it. */
  isFalling = false
  private readonly layers: Layer[]
  private readonly light = { value: new THREE.Color() }
  private readonly snow = { value: new THREE.Color() }
  private readonly sand = { value: new THREE.Color() }
  private readonly time = { value: 0 }
  private readonly height = { value: 0.001 }
  private moment: number | null = null
  private readonly lastCamera = new THREE.Vector3()
  private readonly speed = new THREE.Vector3()
  private readonly way = new THREE.Vector3()
  private looks: PrecipitationLooks = {}

  /** `depth` is that of what stands behind it. */
  constructor(
    private readonly cover: RainCover,
    depth: Record<string, THREE.IUniform>
  ) {
    this.scene.name = 'Weather'
    let state = 7
    // The same ones every time.
    const random = () => {
      state = (state * 48271) % 2147483647
      return state / 2147483647
    }
    const layer = (count: number, box: [number, number, number], shaders: [string, string], look: [number, number, number, number], rest: Omit<Layer, 'mesh' | 'moved'> & { tiles?: number; softness?: number }): Layer => {
      const moved = PACES.map(() => new THREE.Vector3())
      const material = new THREE.ShaderMaterial({
        vertexShader: shaders[0],
        fragmentShader: shaders[1],
        uniforms: {
          ...depth,
          box: { value: new THREE.Vector3(...box) },
          moved: { value: moved },
          amount: { value: 0 },
          height: this.height,
          tCover: { value: cover.texture },
          way: { value: this.way },
          look: { value: new THREE.Vector4(...look) },
          light: rest.isDust ? this.sand : rest.isSnow ? this.snow : this.light,
          time: this.time,
          tiles: { value: rest.tiles ?? 1 },
          softness: { value: rest.softness ?? 0.6 },
          map: { value: null },
          hasMap: { value: 0 },
        },
        transparent: true,
        depthTest: false,
        depthWrite: false,
        // The color is added up, and alpha keeps what is left of what's behind.
        blending: THREE.CustomBlending,
        blendSrc: THREE.SrcAlphaFactor,
        blendDst: THREE.OneMinusSrcAlphaFactor,
        blendSrcAlpha: THREE.ZeroFactor,
        blendDstAlpha: THREE.OneMinusSrcAlphaFactor,
        side: THREE.DoubleSide,
      })
      const mesh = new THREE.Mesh(quad(count, random), material)
      mesh.frustumCulled = false
      mesh.visible = false
      this.scene.add(mesh)
      return { mesh, moved, ...rest }
    }
    const rain: Layer['amount'] = (weather, fall) => weather.fall * fall.rain
    const snow: Layer['amount'] = (weather, fall) => weather.fall * fall.snow
    const dust: Layer['amount'] = (weather) => weather.dust
    this.layers = [
      layer(5200, [20, 14, 20], [DROP_VERTEX, DROP_FRAGMENT], [0.012, 0.05, 0.5, 0], { falls: 9, carried: 1, amount: rain }),
      // Further off they are only seen many at a time.
      layer(11000, [64, 32, 64], [DROP_VERTEX, DROP_FRAGMENT], [0.02, 0.08, 0.5, 0], { falls: 10, carried: 1, amount: rain }),
      layer(900, [1, 1, 1], [SPLASH_VERTEX, SPLASH_FRAGMENT], [0, 0, 0, 0], { picture: 'splash', falls: 0, carried: 0, amount: rain }),
      layer(7000, [26, 16, 26], [FLAKE_VERTEX, FLAKE_FRAGMENT], [0.07, 0.16, 0.35, 1], { picture: 'flake', falls: 1.6, carried: 0.8, amount: snow, isSnow: true, tiles: 4 }),
      layer(12000, [70, 32, 70], [FLAKE_VERTEX, FLAKE_FRAGMENT], [0.12, 0.24, 0.5, 1], { picture: 'flake', falls: 1.8, carried: 0.8, amount: snow, isSnow: true, tiles: 4, softness: 10 }),
      layer(70, [44, 16, 44], [FLAKE_VERTEX, FLAKE_FRAGMENT], [7, 9, 0.6, 0.22], { picture: 'puff', falls: 0.7, carried: 1.2, amount: snow, tiles: 5, softness: 6 }),
      layer(5000, [26, 14, 26], [FLAKE_VERTEX, FLAKE_FRAGMENT], [0.03, 0.09, 0.3, 1], { picture: 'dust', falls: 0.3, carried: 7, amount: dust, isDust: true, tiles: 4 }),
      layer(60, [60, 16, 60], [FLAKE_VERTEX, FLAKE_FRAGMENT], [8, 13, 0.8, 0.32], { picture: 'puff', falls: 0, carried: 6, amount: dust, isDust: true, tiles: 5, softness: 7 }),
    ]
  }

  /** The game's own pictures, once its files are open, or none. */
  setLooks(looks: PrecipitationLooks) {
    for (const texture of Object.values(this.looks)) texture.dispose()
    this.looks = looks
    for (const { mesh, picture } of this.layers) {
      const texture = picture && looks[picture]
      mesh.material.uniforms.map.value = texture ?? null
      mesh.material.uniforms.hasMap.value = texture ? 1 : 0
    }
  }

  /** `wind` is where it blows (three.js's x and z), `fall` what comes down here, `air` the color of the haze and `sun` what the sun adds to it. */
  update(camera: THREE.PerspectiveCamera, moment: number, dt: number, weather: WeatherState, fall: { rain: number; snow: number }, wind: THREE.Vector2, light: { air: THREE.Color; sun: THREE.Color }, pixels: number, isPatient: boolean) {
    const { position } = camera
    const isHere = position.y < CLOUDS
    let isAny = false
    // Going back in time takes them back the same way.
    const passed = this.moment === null ? moment : moment - this.moment
    this.moment = moment
    const drift = weather.drift
    for (const { mesh, amount, moved, falls, carried } of this.layers) {
      const { uniforms } = mesh.material
      const value = isHere ? amount(weather, fall) : 0
      mesh.visible = value > 0.01
      isAny ||= mesh.visible
      uniforms.amount.value = value
      const { x, y, z } = uniforms.box.value as THREE.Vector3
      moved.forEach((at, i) => {
        const far = passed * PACES[i]
        at.set((at.x + wind.x * drift * carried * far) % x, (at.y - falls * far) % y, (at.z + wind.y * drift * carried * far) % z)
      })
    }
    this.isFalling = isAny
    if (!isAny) {
      this.lastCamera.copy(position)
      return
    }
    this.cover.update(position, isPatient)
    // Streaks lean against whoever flies through them. A jump to somewhere else isn't flying.
    const flown = this.lastCamera.sub(position).negate()
    if (dt > 0 && flown.length() < 200 * dt) this.speed.lerp(flown.divideScalar(dt).clampLength(0, FASTEST), 1 - Math.exp(-dt * 8))
    else this.speed.set(0, 0, 0)
    this.lastCamera.copy(position)
    this.way.set(wind.x * drift, -9, wind.y * drift).sub(this.speed)
    // Far too large for what the graphics card counts with, after a day.
    this.time.value = moment % 3600
    this.height.value = (2 * Math.tan((camera.fov * THREE.MathUtils.DEG2RAD) / 2)) / Math.max(1, pixels)
    this.light.value.copy(light.air).lerp(light.sun, 0.12).multiplyScalar(1.35)
    this.snow.value.copy(this.light.value).multiplyScalar(1.7)
    this.sand.value.copy(light.air).multiplyScalar(1.25)
  }

  dispose() {
    this.setLooks({})
    for (const { mesh } of this.layers) {
      mesh.geometry.dispose()
      mesh.material.dispose()
    }
  }
}
