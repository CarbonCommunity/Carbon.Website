import * as THREE from 'three'
import { type Climate, CLIMATE, type Weather, type WeatherId } from '../../../rust-files/climate'

/** How fast one weather gives way to the next (per second), and the ground gets wet and dries. */
const CHANGE = 0.8
const WETTING = 0.25
const DRYING = 0.05
/** Fog of a kind of weather, per metre at the height of the sea, for the thickest there is, and its fall. */
const THICKEST = 0.013
/** The game's lightning strikes this often (s), give or take. */
const PAUSE = 10
const PAUSE_VARIES = 5
/** How long one lasts (s). */
const STRIKE = 0.7
/** Every other one stays in the clouds. */
const BOLTS = 0.5

const KEYS = Object.keys(CLIMATE.clear) as (keyof Weather)[]

const hash = (n: number) => {
  const x = Math.sin(n * 127.1 + 11.7) * 43758.5453
  return x - Math.floor(x)
}

export interface Strike {
  /** Which one it is, for all that is by chance about it. */
  id: number
  /** Seconds since it struck. */
  age: number
  /** How bright it is right now, 1 at most. */
  light: number
  /** To the side it is seen on (radians), and how far away (m). */
  angle: number
  distance: number
  hasBolt: boolean
}

/** The weather there is now, on its way to the one that was picked. */
export class WeatherState {
  /** The numbers of the game's presets, blended. */
  readonly now: Weather = { ...CLIMATE.clear }
  /** 0 to 1: how much of the fog is what the weather was picked for, and how much is dust. */
  fogginess = 0
  dust = 0
  /** How wet the ground is, 0 to 1. */
  wetness = 0
  /** Goes up whenever anything about it changed. */
  version = 0
  /** Lightning lights up everything at once, which not everybody can take. */
  hasFlashes = true

  private id: WeatherId = 'clear'
  private climate: Climate = CLIMATE
  private isNew = true

  get picked() {
    return this.id
  }

  /** At once, or little by little. */
  set(id: WeatherId, isAtOnce = false) {
    if (isAtOnce) this.isNew = true
    // One kept from another version may be gone.
    this.id = id in CLIMATE ? id : 'clear'
  }

  setClimate(climate: Climate) {
    this.climate = climate
  }

  /** Says whether it changed at once. */
  update(dt: number) {
    const isAtOnce = this.isNew
    const target = this.climate[this.id]
    const part = this.isNew ? 1 : 1 - Math.exp(-dt * CHANGE)
    let isMoving = false
    const move = (from: number, to: number) => {
      if (from === to) return to
      isMoving = true
      const next = from + (to - from) * part
      return Math.abs(to - next) < 0.002 * Math.max(1, Math.abs(to)) ? to : next
    }
    for (const key of KEYS) this.now[key] = move(this.now[key], target[key])
    this.fogginess = move(this.fogginess, this.id === 'fog' || this.id === 'dust' ? 1 : 0)
    this.dust = move(this.dust, this.id === 'dust' ? 1 : 0)
    if (isMoving) this.version++
    const wet = Math.min(1, Math.sqrt(target.rain))
    if (this.isNew) this.wetness = wet
    else this.wetness = this.wetness < wet ? Math.min(wet, this.wetness + dt * WETTING) : Math.max(wet, this.wetness - dt * DRYING)
    this.isNew = false
    return isAtOnce
  }

  /** How much falls down: a little of it looks like next to nothing, so it counts for more. */
  get fall() {
    return Math.min(1, Math.sqrt(this.now.rain))
  }

  /** Of the wind in the trees, 1 on a clear day. */
  get sway() {
    const { wind, turbulence } = this.now
    return 1 + Math.min(1, wind) * 0.75 + Math.max(0, turbulence - 0.2) * 0.5
  }

  /** What falls is carried this far along the wind (m/s). */
  get drift() {
    const { wind, turbulence } = this.now
    return 1 + Math.max(0, turbulence - 0.2) * 3 + Math.min(1, wind) * 4
  }

  /** How high the waves are: much higher ones than these would need longer waves too. */
  get swell() {
    const { ocean } = this.now
    return ocean < 1 ? 0.4 + 0.6 * ocean : 1 + (ocean - 1) * 0.24
  }

  /** Per metre, at the height of the sea. */
  get thickness() {
    return THICKEST * Math.max(0, (this.now.fog - CLIMATE.clear.fog) / (CLIMATE.fog.fog - CLIMATE.clear.fog)) ** 1.25
  }

  /** The same strikes at the same time, so a video can be made in any order. */
  strikeAt(moment: number): Strike | null {
    if (this.now.thunder < 0.5 || !this.hasFlashes) return null
    const id = Math.floor(moment / PAUSE)
    const age = moment - id * PAUSE - hash(id) * PAUSE_VARIES
    if (age < 0 || age > STRIKE) return null
    // A flash, and a weaker one or two right after it.
    const again = 0.12 + hash(id + 0.3) * 0.16
    const pulse = (at: number, size: number) => (age < at ? 0 : size * Math.exp((at - age) * 11))
    const light = Math.min(1, pulse(0, 1) + pulse(again, 0.7) + pulse(again * 2.1, 0.35)) * THREE.MathUtils.smoothstep(STRIKE - age, 0, 0.15)
    return { id, age, light, angle: hash(id + 0.5) * Math.PI * 2, distance: 900 + hash(id + 0.7) * 2600, hasBolt: hash(id + 0.9) < BOLTS }
  }
}

/** The game's: none in the snow, and half as much in the desert. Weights are arid, temperate, tundra, arctic, jungle. */
export function fallOf(weights: ArrayLike<number>) {
  let total = 0
  for (let i = 0; i < 5; i++) total += weights[i]
  const [arid, arctic] = total > 0 ? [weights[0] / total, weights[3] / total] : [0, 0]
  return { rain: (1 - arid / 2) * (1 - arctic), snow: arctic }
}

/** For every lit material: x is how wet everything under the open sky is. */
export const WET = { x: 0, y: 0, z: 0, w: 0 }
export const WET_UNIFORMS = { weatherWet: { value: WET } }

export const WET_PARS = /* glsl */ `
uniform vec4 weatherWet;
float wetNoise( vec2 p ) {
	vec2 i = floor( p );
	vec2 f = fract( p );
	f = f * f * ( 3.0 - 2.0 * f );
	vec4 h = fract( sin( vec4( dot( i, vec2( 12.9898, 78.233 ) ), dot( i + vec2( 1.0, 0.0 ), vec2( 12.9898, 78.233 ) ), dot( i + vec2( 0.0, 1.0 ), vec2( 12.9898, 78.233 ) ), dot( i + 1.0, vec2( 12.9898, 78.233 ) ) ) ) * 43758.5453 );
	return mix( mix( h.x, h.y, f.x ), mix( h.z, h.w, f.x ), f.y );
}
`

/** Goes where a lit material knows what it is made of. Rain makes it darker and smooth, and stands in puddles where it is level. */
export const WET_SURFACE = /* glsl */ `
if ( weatherWet.x > 0.0 ) {
	vec3 wetAt = cameraPosition - transpose( mat3( viewMatrix ) ) * vViewPosition;
	float wetUp = ( vec4( normal, 0.0 ) * viewMatrix ).y;
	// Snow stays as it is, and so does what is indoors.
	float wet = weatherWet.x * envVolumeLight( vec3( wetAt.xy, - wetAt.z ) ).x;
	wet *= 1.0 - smoothstep( 0.45, 0.75, min( diffuseColor.r, min( diffuseColor.g, diffuseColor.b ) ) );
	float wetSoaked = wet * ( 0.3 + 0.7 * smoothstep( -0.2, 0.5, wetUp ) );
	vec3 wetFlat = normalize( cross( dFdx( vViewPosition ), dFdy( vViewPosition ) ) );
	float wetLevel = smoothstep( 0.965, 0.995, abs( ( vec4( wetFlat, 0.0 ) * viewMatrix ).y ) );
	float wetPuddle = wetLevel <= 0.0 ? 0.0 : wet * wetLevel * smoothstep( 0.56, 0.74, wetNoise( wetAt.xz * 0.23 ) * 0.65 + wetNoise( wetAt.xz * 0.9 ) * 0.35 ) * ( 1.0 - smoothstep( 60.0, 160.0, length( vViewPosition ) ) );
	float wetDark = mix( 1.0, 0.62, wetSoaked ) * mix( 1.0, 0.72, wetPuddle );
	material.diffuseColor *= wetDark;
	material.diffuseContribution *= wetDark;
	material.roughness = mix( material.roughness, max( 0.24, material.roughness * 0.5 ), wetSoaked * 0.8 );
	material.roughness = mix( material.roughness, 0.07, wetPuddle );
	normal = normalize( mix( normal, ( viewMatrix * vec4( 0.0, 1.0, 0.0, 0.0 ) ).xyz, wetPuddle * 0.9 ) );
}
`
