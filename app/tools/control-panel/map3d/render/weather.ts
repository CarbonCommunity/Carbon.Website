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

/** For every lit material: x is how wet everything under the open sky is, y how much rain falls on it, and z the time (s). */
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
// Where water stands on level ground.
float wetPuddles( vec2 at ) {
	return smoothstep( 0.5, 0.66, wetNoise( at * 0.23 ) * 0.65 + wetNoise( at * 0.9 ) * 0.35 );
}
// The slope of the rings that drops make in standing water: one at a time in each cell.
vec2 wetRings( vec2 p ) {
	vec2 cell = floor( p );
	vec2 chance = fract( sin( vec2( dot( cell, vec2( 127.1, 311.7 ) ), dot( cell, vec2( 269.5, 183.3 ) ) ) ) * 43758.5453 );
	float turn = weatherWet.z * mix( 1.1, 1.7, chance.y ) + chance.x * 9.0;
	float age = fract( turn );
	vec2 spot = 0.3 + 0.4 * fract( chance.yx * 17.0 + floor( turn ) * vec2( 0.618, 0.414 ) );
	vec2 away = p - cell - spot;
	float far = length( away );
	float ring = ( far - age * 0.3 ) * 14.0;
	return away / max( far, 1e-3 ) * sin( ring * 3.0 ) * exp( - ring * ring ) * ( 1.0 - age ) * step( chance.x, weatherWet.y );
}
`

/** Goes where a lit material knows what it is made of. Rain makes it darker and smooth, covers it in a film of water, and stands in puddles where it is level. */
export const WET_SURFACE = /* glsl */ `
float wetFilm = 0.0;
vec3 wetNormal = normal;
float wetRough = 1.0;
float wetSmooth = 0.0;
if ( weatherWet.x > 0.0 ) {
	vec3 wetAt = cameraPosition - transpose( mat3( viewMatrix ) ) * vViewPosition;
	float wetUp = ( vec4( normal, 0.0 ) * viewMatrix ).y;
	// Snow stays as it is, and so does what is indoors.
	float wet = weatherWet.x * envVolumeLight( vec3( wetAt.xy, - wetAt.z ) ).x;
	wet *= 1.0 - smoothstep( 0.72, 0.9, min( diffuseColor.r, min( diffuseColor.g, diffuseColor.b ) ) );
	float wetSoaked = wet * ( 0.3 + 0.7 * smoothstep( -0.2, 0.5, wetUp ) );
	vec3 wetFlat = normalize( cross( dFdx( vViewPosition ), dFdy( vViewPosition ) ) );
	float wetLevel = smoothstep( 0.965, 0.995, abs( ( vec4( wetFlat, 0.0 ) * viewMatrix ).y ) );
	float wetPuddle = wetLevel <= 0.0 ? 0.0 : wet * wetLevel * wetPuddles( wetAt.xz ) * ( 1.0 - smoothstep( 60.0, 160.0, length( vViewPosition ) ) );
	float wetDark = mix( 1.0, 0.62, wetSoaked ) * mix( 1.0, 0.72, wetPuddle );
	material.diffuseColor *= wetDark;
	material.diffuseContribution *= wetDark;
	float wetFar = length( vViewPosition );
	material.roughness = mix( material.roughness, max( 0.2, material.roughness * 0.38 ), wetSoaked );
	material.roughness = mix( material.roughness, 0.07, wetPuddle );
	vec3 wetTop = vec3( 0.0, 1.0, 0.0 );
	if ( wetPuddle > 0.01 && weatherWet.y > 0.0 && wetFar < 30.0 ) {
		vec2 slope = wetRings( wetAt.xz * 3.1 ) + wetRings( wetAt.zx * 4.3 + 7.7 );
		wetTop.xz += slope * 0.3 * ( 1.0 - smoothstep( 12.0, 30.0, wetFar ) );
	}
	normal = normalize( mix( normal, ( viewMatrix * vec4( wetTop, 0.0 ) ).xyz, wetPuddle * 0.9 ) );
	// The film lies over the small bumps, thinner in some places than in others.
	wetNormal = normalize( mix( normal, nonPerturbedNormal, 0.6 * ( 1.0 - wetPuddle ) ) );
	wetFilm = wetSoaked * mix( 0.45, 1.0, max( wetPuddle, smoothstep( 0.25, 0.65, wetNoise( wetAt.xz * 1.7 + wetAt.y * 1.3 ) ) ) );
	wetSmooth = wetPuddle;
	wetRough = min( 1.0, mix( 0.1, 0.32, smoothstep( 15.0, 150.0, wetFar ) ) * ( 1.0 - 0.4 * wetPuddle ) + geometryRoughness );
}
`

/** Goes where a lit material has added up its light, before rooms dim it: what the water on it mirrors of the sky. */
export const WET_SHINE = /* glsl */ `
#if defined( STANDARD ) && defined( USE_ENVMAP ) && defined( RE_IndirectSpecular )
if ( wetFilm > 0.0 ) {
	float wetFacing = saturate( dot( wetNormal, geometryViewDir ) );
	float wetMirror = wetFilm * min( 0.11 + 0.89 * pow( 1.0 - wetFacing, 4.5 ), mix( 0.6, 0.95, wetSmooth ) );
	#ifdef RUST_WIND
		// Blades and leaves only hold drops.
		wetMirror = min( wetMirror, 0.05 );
	#endif
	// Low over the ground there are hills and trees to mirror, not the sky.
	float wetSky = ( vec4( reflect( - geometryViewDir, wetNormal ), 0.0 ) * viewMatrix ).y;
	float wetUnder = 1.0 - wetMirror;
	reflectedLight.directDiffuse *= wetUnder;
	reflectedLight.indirectDiffuse *= wetUnder;
	reflectedLight.indirectSpecular = reflectedLight.indirectSpecular * wetUnder + getIBLRadiance( geometryViewDir, wetNormal, wetRough ) * mix( 0.35, 1.15, smoothstep( -0.05, 0.4, wetSky ) ) * wetMirror;
}
#endif
`
