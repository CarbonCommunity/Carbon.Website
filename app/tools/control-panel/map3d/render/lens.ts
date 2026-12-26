import * as THREE from 'three'

/** What a real camera would add to the picture. */
export interface LensLook {
  /** How far things right in front of the camera are spread out, as a part of the picture's height. 0 is none. */
  near: number
  /** The same for things far behind what is sharp. */
  far: number
  /** What is sharp, in metres. Null for what is in the middle, found by itself. */
  focus: number | null
  /** How much of the way to the next distance it goes with this picture, 1 for all of it. */
  pull: number
  /** The part of the canvas's height that counts, as pictures may be cut out of its middle. */
  part: number
  /** Colors what is too close and too far to be sharp, and draws a line where it is sharpest. */
  guide?: boolean
  /** From where to where the camera moves while this picture is taken, as what takes the world to the picture (three.js space). */
  way: [THREE.Matrix4, THREE.Matrix4] | null
}

const VERTEX = 'varying vec2 vUv; void main() { vUv = position.xy * 0.5 + 0.5; gl_Position = vec4(position.xy, 0.0, 1.0); }'

/** So many places in the middle are looked at to find out how far away it is. */
const SPOTS = 9
/** This part of them is closer than what is sharp. Below a half, as things in the middle often have gaps to what is far behind. */
const CLOSER = 0.35
const FOCUS_FRAGMENT = /* glsl */ `
uniform sampler2D tDepth;
uniform vec2 unproject;
uniform vec2 reach;
varying vec2 vUv;
void main() {
  gl_FragColor = vec4(unproject.y / (texture2D(tDepth, 0.5 + (vUv - 0.5) * reach).r + unproject.x), 0.0, 0.0, 1.0);
}`

/**
 * Spreads out what isn't sharp. Each pixel looks around itself for others that are spread out as far as to it. What is
 * behind it only counts as far as it is blurred itself, so nothing leaks over the edge of something sharp.
 */
const BLUR_FRAGMENT = /* glsl */ `
uniform sampler2D tInput;
uniform sampler2D tDepth;
uniform vec2 unproject;
uniform vec2 texel;
uniform float focus;
/** In pixels, of what is closer than that and what is farther, and the larger of the two. */
uniform vec2 sizes;
uniform float most;
uniform float frame;
uniform float guide;
varying vec2 vUv;

float farAt(vec2 uv) {
  return max(0.01, unproject.y / (texture2D(tDepth, uv).r + unproject.x));
}
/** How far from being sharp something is, from 0 to 1. */
float offAt(float far) {
  // Things a bit closer or farther are sharp too.
  return clamp(far > focus ? (1.0 - focus / far - 0.2) / 0.8 : (focus / far - 1.25) * 0.8, 0.0, 1.0);
}
float sizeAt(float far) {
  return offAt(far) * (far > focus ? sizes.y : sizes.x);
}
// Lights stay bright when they are spread out.
vec3 light(vec2 uv) {
  vec3 c = texture2D(tInput, uv).rgb;
  c *= c;
  return c / (1.0 - 0.9 * min(1.0, max(c.r, max(c.g, c.b))));
}

void main() {
  float far = farAt(vUv);
  float own = sizeAt(far);
  vec3 sum = light(vUv);
  float turn = fract(52.9829189 * fract(dot(gl_FragCoord.xy + 5.588238 * frame, vec2(0.06711056, 0.00583715)))) * 6.2831853;
  for (int i = 1; i <= SAMPLES; i++) {
    float away = most * sqrt(float(i) / float(SAMPLES));
    float angle = float(i) * 2.39996323 + turn;
    vec2 uv = vUv + vec2(cos(angle), sin(angle)) * away * texel;
    float there = farAt(uv);
    float size = sizeAt(there);
    if (there > far) size = min(size, own * 2.0);
    sum += mix(sum / float(i), light(uv), smoothstep(away - 0.7, away + 0.7, size));
  }
  sum /= float(SAMPLES + 1);
  sum /= 1.0 + 0.9 * max(sum.r, max(sum.g, sum.b));
  vec3 color = sqrt(sum);
  if (guide > 0.5) {
    float off = offAt(far);
    vec3 tint = (far > focus ? vec3(1.0, 0.42, 0.08) : vec3(0.1, 0.45, 1.0)) * (0.35 + 0.65 * dot(color, vec3(0.3, 0.6, 0.1)));
    if (off > 0.0) color = mix(color, tint, 0.3 + 0.45 * off);
    color = mix(color, vec3(0.55, 1.0, 0.2), 0.85 * (1.0 - smoothstep(0.008, 0.014, abs(log(far / focus)))));
  }
  gl_FragColor = vec4(color, 1.0);
}`

/** How far each pixel moves (in pixels, from the middle to either end) while the picture is taken, and its distance. */
const MOVED_FRAGMENT = /* glsl */ `
uniform sampler2D tDepth;
uniform vec2 unproject;
uniform vec2 size;
uniform mat4 toStart;
uniform mat4 toEnd;
uniform float reversed;
uniform float most;
varying vec2 vUv;
void main() {
  float depth = texture2D(tDepth, vUv).r;
  vec4 at = vec4(vUv * 2.0 - 1.0, reversed > 0.5 ? depth : depth * 2.0 - 1.0, 1.0);
  vec4 a = toStart * at;
  vec4 b = toEnd * at;
  vec2 moved = a.w * b.w > 0.0 ? (b.xy / b.w - a.xy / a.w) * 0.25 * size : vec2(0.0);
  float far = length(moved);
  gl_FragColor = vec4(moved * min(1.0, most / max(far, 1e-4)), unproject.y / (depth + unproject.x), 1.0);
}`

/** The fastest of each tile, and then of the tiles around it as well: that may be spread over its edge. */
const TILE_FRAGMENT = /* glsl */ `
uniform sampler2D tMoved;
uniform vec2 texel;
varying vec2 vUv;
void main() {
  vec2 best = vec2(0.0);
  for (int y = 0; y < SPAN; y++) {
    for (int x = 0; x < SPAN; x++) {
      vec2 moved = texture2D(tMoved, vUv + (vec2(x, y) - float(SPAN - 1) * 0.5) * texel).xy;
      if (dot(moved, moved) > dot(best, best)) best = moved;
    }
  }
  gl_FragColor = vec4(best, 0.0, 1.0);
}`

/** Smears the picture along the way things go. After McGuire et al., "A Reconstruction Filter for Plausible Motion Blur". */
const MOTION_FRAGMENT = /* glsl */ `
uniform sampler2D tInput;
uniform sampler2D tMoved;
uniform sampler2D tTiles;
uniform vec2 size;
uniform float frame;
varying vec2 vUv;

float cone(float away, float speed) {
  return clamp(1.0 - away / max(speed, 1e-3), 0.0, 1.0);
}
float cylinder(float away, float speed) {
  return 1.0 - smoothstep(0.95 * speed, 1.05 * speed + 1e-3, away);
}
/** 1 where a is in front of b, or about as far. */
float inFront(float a, float b) {
  return clamp(1.0 - (a - b) / (0.05 * min(a, b) + 0.01), 0.0, 1.0);
}

void main() {
  vec3 own = texture2D(tInput, vUv).rgb;
  vec2 way = texture2D(tTiles, vUv).xy;
  if (dot(way, way) < 0.25) {
    gl_FragColor = vec4(own, 1.0);
    return;
  }
  vec3 here = texture2D(tMoved, vUv).xyz;
  float speed = max(0.5, length(here.xy));
  float weight = 1.0 / speed;
  vec3 sum = own * own * weight;
  float shift = fract(52.9829189 * fract(dot(gl_FragCoord.xy + 5.588238 * frame, vec2(0.06711056, 0.00583715)))) - 0.5;
  for (int i = 0; i < SAMPLES; i++) {
    float t = mix(-1.0, 1.0, (float(i) + shift + 1.0) / float(SAMPLES + 1));
    vec2 uv = vUv + way * t / size;
    float away = length(way) * abs(t);
    vec3 there = texture2D(tMoved, uv).xyz;
    float other = max(0.5, length(there.xy));
    float w = inFront(there.z, here.z) * cone(away, other) + inFront(here.z, there.z) * cone(away, speed) + cylinder(away, other) * cylinder(away, speed) * 2.0;
    vec3 c = texture2D(tInput, uv).rgb;
    sum += c * c * w;
    weight += w;
  }
  gl_FragColor = vec4(sqrt(sum / weight), 1.0);
}`

const COPY_FRAGMENT = 'uniform sampler2D tInput; varying vec2 vUv; void main() { gl_FragColor = vec4(texture2D(tInput, vUv).rgb, 1.0); }'

/** The largest spread of anything that moves, as a part of the picture's height, to either side. */
const MOTION_MOST = 0.04
const TILE_SPAN = 16
/**
 * Up to this far away (m) what is sharp gets all of the blur around it, and less and less beyond, as with a real lens.
 * A whole valley with a blurred background looks like a miniature.
 */
const CLOSE = 15
/** Half of the angle that this is for, as a tangent. Wider ones blur less, too. */
const USUAL_ANGLE = Math.tan((25 * Math.PI) / 180)
const FOCUS_NEWS = 200

const picture = (filter: THREE.MagnificationTextureFilter = THREE.LinearFilter) => new THREE.WebGLRenderTarget(1, 1, { type: THREE.HalfFloatType, depthBuffer: false, minFilter: filter, magFilter: filter, generateMipmaps: false })
const pass = (fragmentShader: string, uniforms: Record<string, unknown>, defines: Record<string, number> = {}) =>
  new THREE.ShaderMaterial({ vertexShader: VERTEX, fragmentShader, defines, uniforms: Object.fromEntries(Object.entries(uniforms).map(([k, value]) => [k, { value }])), depthTest: false, depthWrite: false, toneMapped: false })

type Draw = (material: THREE.ShaderMaterial, output: THREE.WebGLRenderTarget | null) => void

/** Depth of field and motion blur, on the finished picture: haze and shaded corners would keep their hard edges otherwise. */
export class Lens {
  /** What the finished picture goes into. */
  readonly input = picture()
  private readonly blurred = picture()
  private readonly moved = picture(THREE.NearestFilter)
  private readonly tiles = picture(THREE.NearestFilter)
  private readonly around = picture(THREE.NearestFilter)
  private readonly spots = new THREE.WebGLRenderTarget(SPOTS, SPOTS, { type: THREE.FloatType, depthBuffer: false, minFilter: THREE.NearestFilter, magFilter: THREE.NearestFilter })
  private readonly values = new Float32Array(SPOTS * SPOTS * 4)
  private readonly unproject = new THREE.Vector2()
  private readonly size = new THREE.Vector2()
  private readonly texel = new THREE.Vector2()
  private readonly finder: THREE.ShaderMaterial
  private readonly blur: THREE.ShaderMaterial
  private readonly mover: THREE.ShaderMaterial
  private readonly tiler = pass(TILE_FRAGMENT, { tMoved: this.moved.texture, texel: new THREE.Vector2() }, { SPAN: TILE_SPAN })
  private readonly spreader = pass(TILE_FRAGMENT, { tMoved: this.tiles.texture, texel: new THREE.Vector2() }, { SPAN: 3 })
  private readonly motion = pass(MOTION_FRAGMENT, { tInput: null, tMoved: this.moved.texture, tTiles: this.around.texture, size: this.size, frame: 0 }, { SAMPLES: 28 })
  private readonly copy = pass(COPY_FRAGMENT, { tInput: null })
  private readonly fromClip = new THREE.Matrix4()
  /** What is sharp right now, and what should be (m). */
  private focus = 0
  private wanted = 0
  private askedAt = -Infinity
  private isAsking = false
  private frame = 0

  constructor(
    private readonly renderer: THREE.WebGLRenderer,
    depth: THREE.DepthTexture
  ) {
    const { unproject, texel, size } = this
    this.finder = pass(FOCUS_FRAGMENT, { tDepth: depth, unproject, reach: new THREE.Vector2() })
    this.blur = pass(BLUR_FRAGMENT, { tInput: this.input.texture, tDepth: depth, unproject, texel, focus: 1, sizes: new THREE.Vector2(), most: 1, frame: 0, guide: 0 }, { SAMPLES: 140 })
    this.mover = pass(MOVED_FRAGMENT, { tDepth: depth, unproject, size, toStart: new THREE.Matrix4(), toEnd: new THREE.Matrix4(), reversed: 0, most: 1 })
  }

  /** How far away it is sharp right now (m). */
  get sharpAt() {
    return this.focus
  }

  /** Makes room for the picture that `render` works on. */
  prepare(width: number, height: number) {
    this.input.setSize(width, height)
    this.size.set(width, height)
    this.texel.set(1 / width, 1 / height)
  }

  /** From `input` to the canvas. `camera` has its own projection back, and `unproject` gives distances: y / (depth + x). */
  render(look: LensLook, camera: THREE.PerspectiveCamera, unproject: { z: number; w: number }, isFilming: boolean, draw: Draw) {
    const { width, height } = this.input
    this.unproject.set(unproject.z, unproject.w)
    let from = this.input
    // Several of the same picture have other grain each, and none together.
    this.blur.uniforms.frame.value = this.motion.uniforms.frame.value = this.frame = isFilming ? (this.frame + 1) % 16 : 0
    if (look.near > 0 || look.far > 0 || look.guide) {
      this.findFocus(look, camera, isFilming, draw)
      const u = this.blur.uniforms
      u.focus.value = this.focus
      u.guide.value = look.guide ? 1 : 0
      const angle = Math.tan((camera.fov * Math.PI) / 360) * look.part
      const by = height * look.part * Math.min(1, CLOSE / this.focus) * Math.min(1.5, USUAL_ANGLE / angle)
      u.sizes.value.set(look.near, look.far).multiplyScalar(by)
      u.most.value = Math.max(look.near, look.far) * by
      const to = look.way ? this.blurred : null
      if (to) to.setSize(width, height)
      draw(this.blur, to)
      if (!to) return
      from = to
    }
    if (!look.way) {
      this.copy.uniforms.tInput.value = from.texture
      return draw(this.copy, null)
    }
    const most = MOTION_MOST * height
    const u = this.mover.uniforms
    this.fromClip.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse).invert()
    u.toStart.value.multiplyMatrices(look.way[0], this.fromClip)
    u.toEnd.value.multiplyMatrices(look.way[1], this.fromClip)
    u.reversed.value = camera.reversedDepth ? 1 : 0
    u.most.value = most
    this.moved.setSize(width, height)
    draw(this.mover, this.moved)
    // As large as the longest way, so only the tiles next to one can reach into it.
    const across = Math.ceil(width / most)
    const down = Math.ceil(height / most)
    this.tiles.setSize(across, down)
    this.around.setSize(across, down)
    this.tiler.uniforms.texel.value.set(1 / (across * TILE_SPAN), 1 / (down * TILE_SPAN))
    draw(this.tiler, this.tiles)
    this.spreader.uniforms.texel.value.set(1 / across, 1 / down)
    draw(this.spreader, this.around)
    this.motion.uniforms.tInput.value = from.texture
    draw(this.motion, null)
  }

  private findFocus(look: LensLook, camera: THREE.PerspectiveCamera, isFilming: boolean, draw: Draw) {
    if (look.focus !== null) return void (this.focus = this.wanted = look.focus)
    const now = performance.now()
    if (isFilming ? look.pull > 0 : (!this.isAsking && now - this.askedAt > FOCUS_NEWS)) {
      this.askedAt = now
      const reach = 0.34 * look.part
      this.finder.uniforms.reach.value.set(reach / camera.aspect, reach)
      draw(this.finder, this.spots)
      const { far } = camera
      const take = () => {
        // The sky has no distance.
        const all = [...this.values].filter((x, i) => i % 4 === 0 && x > 0 && x < far * 0.9).sort((a, b) => a - b)
        if (all.length) this.wanted = all[Math.floor(all.length * CLOSER)]
        else if (!this.wanted) this.wanted = far * 0.1
      }
      if (isFilming) {
        this.renderer.readRenderTargetPixels(this.spots, 0, 0, SPOTS, SPOTS, this.values)
        take()
      } else {
        // Waiting for the graphics card would hold up the view.
        this.isAsking = true
        this.renderer.readRenderTargetPixelsAsync(this.spots, 0, 0, SPOTS, SPOTS, this.values).then(take, () => {}).finally(() => (this.isAsking = false))
      }
    }
    if (!this.wanted) this.wanted = 50
    this.focus = this.focus ? this.focus * (this.wanted / this.focus) ** look.pull : this.wanted
  }

  /** Lets go of its memory until it is used again. */
  rest() {
    for (const x of [this.input, this.blurred, this.moved, this.tiles, this.around]) if (x.width > 1) x.setSize(1, 1)
  }

  dispose() {
    for (const x of [this.input, this.blurred, this.moved, this.tiles, this.around, this.spots, this.finder, this.blur, this.mover, this.tiler, this.spreader, this.motion, this.copy]) x.dispose()
  }
}
