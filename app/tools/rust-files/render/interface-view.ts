import * as THREE from 'three'
import type { AssetClient } from '../client'
import { type FontData, GLYPH_SIZE } from '../font'
import type { Color, InterfaceData, InterfaceGradient, InterfaceImage, InterfaceNode, InterfaceText, Sides } from '../interface'
import type { TextureData } from '../unity/texture'
import { createTexture, detectCaps, type GpuCaps } from './gpu-textures'
import { arrange, type Arranged, type PlacedNode } from './interface-layout'
import { InterfaceFont } from './interface-text'

const TEXTURE_SIZE = 1024
const FONT_SIZE = 2048
/** A picture that repeats more often than this is stretched. */
const MOST_TILES = 4096
const MARGIN = 0.05
const CLOSEST = 24
const IN_METRES = 12
/** Backdrops that are larger than this are only there to cover any screen. */
const VAST = 2400
const NO_CLIP: Sides = [-1e6, -1e6, 1e6, 1e6]
/** Position, place in the texture, color, clip, weight. */
const STRIDE = 13

const VERTEX = /* glsl */ `
attribute vec4 tint;
attribute vec4 clip;
attribute float weight;
uniform vec4 view;
varying vec2 at;
varying vec2 spot;
varying vec4 color;
varying vec4 bounds;
varying float bold;
void main() {
  at = uv;
  spot = position.xy;
  color = tint;
  bounds = clip;
  bold = weight;
  gl_Position = vec4((position.xy - view.xy) * view.zw, 0.0, 1.0);
}`

const FRAGMENT = /* glsl */ `
uniform sampler2D source;
uniform int mode;
uniform float spread;
uniform float least;
varying vec2 at;
varying vec2 spot;
varying vec4 color;
varying vec4 bounds;
varying float bold;
void main() {
  if (spot.x < bounds.x || spot.y < bounds.y || spot.x > bounds.z || spot.y > bounds.w) discard;
  vec4 result = color;
  if (mode == 1) {
    result *= texture2D(source, at);
  } else if (mode == 2) {
    result.a *= texture2D(source, at).r;
  } else if (mode == 3) {
    // How far each point is from the edge of a letter, which stays sharp at any size.
    vec4 found = texture2D(source, at);
    vec2 step = fwidth(at);
    float range = 2.0 * spread / max(max(step.x, step.y), 1e-6);
    result.a *= clamp((min(found.r, found.a) - 0.5 + bold) * max(range, 1.0) + 0.5, 0.0, 1.0);
  }
  if (least > 0.0) {
    if (result.a < least * color.a || color.a <= 0.0) discard;
  }
  gl_FragColor = vec4(result.rgb * result.a, result.a);
}`

/** What the stage of a model has behind it, too. */
const BACK = /* glsl */ `
varying vec2 at;
vec3 light(vec3 c) { return mix(c / 12.92, pow((c + 0.055) / 1.055, vec3(2.4)), step(0.04045, c)); }
void main() {
  vec2 from = (at - vec2(0.5, 0.58)) / vec2(0.7071, 0.82);
  gl_FragColor = vec4(light(mix(vec3(0.333, 0.314, 0.29), vec3(0.169, 0.157, 0.149), clamp(length(from) / 0.78, 0.0, 1.0))), 1.0);
}`

const FLAT = /* glsl */ `
varying vec2 at;
void main() {
  at = uv;
  gl_Position = vec4(position.xy, 0.0, 1.0);
}`

const OUTPUT = /* glsl */ `
uniform sampler2D source;
varying vec2 at;
void main() {
  vec3 c = clamp(texture2D(source, at).rgb, 0.0, 1.0);
  gl_FragColor = vec4(mix(c * 12.92, 1.055 * pow(c, vec3(1.0 / 2.4)) - 0.055, step(0.0031308, c)), 1.0);
}`

const enum Mode {
  Plain,
  Picture,
  /** Only its transparency. */
  Mask,
  Letters,
}

/** Whether what is drawn goes into the mask, comes out of it, or stays in it. */
type Step = 'in' | 'out' | null

interface Batch {
  texture: THREE.Texture | null
  mode: Mode
  spread: number
  depth: number
  step: Step
  isHidden: boolean
  vertices: number[]
  count: number
}

interface Font {
  layout: InterfaceFont
  texture: THREE.Texture | null
  spread: number
}

interface Source {
  texture: THREE.Texture
  mode: Mode
  width: number
  height: number
}

const toLight = (x: number) => (x <= 0.04045 ? x / 12.92 : ((x + 0.055) / 1.055) ** 2.4)
const inside = (a: Sides, b: Sides): Sides => [Math.max(a[0], b[0]), Math.max(a[1], b[1]), Math.min(a[2], b[2]), Math.min(a[3], b[3])]
const pointOf = ({ matrix: [a, b, c, d, e, f] }: PlacedNode, x: number, y: number) => [a * x + c * y + e, b * x + d * y + f] as const

/** The rectangle around a node, which may be turned. */
function boundsOf(node: PlacedNode): Sides {
  const corners = [pointOf(node, 0, 0), pointOf(node, node.width, 0), pointOf(node, 0, node.height), pointOf(node, node.width, node.height)]
  const xs = corners.map((x) => x[0])
  const ys = corners.map((x) => x[1])
  return [Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys)]
}

/** Draws the interfaces of the game: laid out by its rules, and with light mixed the way it does. */
export class InterfaceView {
  private readonly renderer: THREE.WebGLRenderer
  private readonly caps: GpuCaps
  private readonly scene = new THREE.Scene()
  private readonly camera = new THREE.Camera()
  private readonly target = new THREE.WebGLRenderTarget(1, 1, { type: THREE.HalfFloatType, samples: 4, stencilBuffer: true, depthBuffer: true, minFilter: THREE.NearestFilter, magFilter: THREE.NearestFilter })
  private readonly plane = new THREE.PlaneGeometry(2, 2)
  private readonly back = new THREE.Mesh(this.plane, new THREE.ShaderMaterial({ vertexShader: FLAT, fragmentShader: BACK, depthTest: false, depthWrite: false, blending: THREE.NoBlending }))
  private readonly outputScene = new THREE.Scene()
  private readonly output = new THREE.ShaderMaterial({ vertexShader: FLAT, fragmentShader: OUTPUT, uniforms: { source: { value: this.target.texture } }, depthTest: false, depthWrite: false, blending: THREE.NoBlending })
  private readonly view = new THREE.Vector4()
  private readonly textures = new Map<string, Promise<Source | null>>()
  private readonly ready = new Map<string, Source>()
  private readonly fonts = new Map<string, Promise<Font | null>>()

  private data: InterfaceData | null = null
  private used: (Font | null)[] = []
  private arranged: Arranged | null = null
  private clips: Sides[] = []
  private isOn: (index: number) => boolean = () => true
  private drawn: number[] = []
  private content: Sides | null = null
  private batches: Batch[] = []
  private showing = 0
  private isDisposed = false
  private frame = 0
  private center: [number, number] = [0, 0]
  /** Pixels of the page for one of the interface's. */
  private zoom = 1
  private closest = CLOSEST
  /** All of it is in view, and stays that way. */
  isFitted = true
  /** After anything moved. */
  onMove = () => {}

  constructor(
    private readonly canvas: HTMLCanvasElement,
    private readonly client: AssetClient,
    private readonly fixed?: { size: [number, number] }
  ) {
    this.renderer = new THREE.WebGLRenderer({ canvas, antialias: false, depth: false, powerPreference: 'low-power', preserveDrawingBuffer: !!fixed })
    this.caps = detectCaps(this.renderer)
    this.back.frustumCulled = false
    const plane = new THREE.Mesh(this.plane, this.output)
    plane.frustumCulled = false
    this.outputScene.add(plane)
  }

  /** False when none of it can be seen. */
  async show(data: InterfaceData, isOn: (index: number) => boolean, onProgress?: (done: number, total: number) => void): Promise<boolean | undefined> {
    const showing = ++this.showing
    const fonts = await Promise.all(data.fonts.map((x) => this.font(x)))
    if (this.isDisposed || showing !== this.showing) return undefined
    this.data = data
    this.used = fonts
    this.isFitted = true
    return this.update(isOn, onProgress)
  }

  /** The same interface with other parts of it turned on. */
  async update(isOn: (index: number) => boolean, onProgress?: (done: number, total: number) => void): Promise<boolean | undefined> {
    const { data } = this
    if (!data) return undefined
    const showing = ++this.showing
    this.isOn = isOn
    // What is only see-through still takes up its place.
    const arranged = arrange(data, this.used.map((x) => x && x.layout), (i) => isOn(i) || (data.nodes[i]!.isActive && !isShownFirst(data.nodes[i]!)))
    const keys = new Set<string>()
    data.nodes.forEach(({ graphic }, i) => {
      if (!arranged.nodes[i] || !isOn(i)) return
      if (graphic?.kind === 'image' && graphic.sprite >= 0) keys.add(data.sprites[graphic.sprite]!.texture)
      if (graphic?.kind === 'picture' && graphic.texture) keys.add(graphic.texture)
    })
    let done = 0
    const missing = [...keys].filter((x) => !this.ready.has(x))
    await Promise.all(missing.map((x) => this.texture(x).then(() => onProgress?.(++done, missing.length))))
    if (this.isDisposed || showing !== this.showing) return undefined
    this.arranged = arranged
    this.build()
    if (this.isFitted) this.fit()
    else this.render()
    return this.content !== null
  }

  private texture(key: string) {
    let pending = this.textures.get(key)
    if (!pending) {
      pending = this.client
        .texture(key, TEXTURE_SIZE)
        .then((data) => {
          const texture = data && !this.isDisposed ? createTexture(data, this.caps) : null
          if (!texture) return null
          const source = { texture, mode: data!.format === 'R8' || data!.format === 'BC4' ? Mode.Mask : Mode.Picture, width: data!.fullWidth, height: data!.fullHeight }
          this.ready.set(key, source)
          return source
        })
        .catch(() => null)
      this.textures.set(key, pending)
    }
    return pending
  }

  private font(path: string) {
    let pending = this.fonts.get(path)
    if (!pending) {
      pending = this.loadFont(path).catch(() => null)
      this.fonts.set(path, pending)
    }
    return pending
  }

  private async loadFont(path: string): Promise<Font | null> {
    const [data, picture] = await Promise.all([this.client.font(path) as Promise<FontData | null>, this.client.picture(path, FONT_SIZE)])
    if (!data?.atlas || this.isDisposed) return null
    let texture: THREE.Texture | null = null
    if (picture) {
      const whole: TextureData = { name: path, format: picture.format, srgb: false, width: picture.width, height: picture.height, fullWidth: picture.fullWidth, fullHeight: picture.fullHeight, depth: 1, mips: [picture.pixels], wrapU: 1, wrapV: 1 }
      texture = createTexture(whole, this.caps, { linear: true })
      if (texture && !(texture instanceof THREE.CompressedTexture)) {
        // Small text skips over most of the picture otherwise.
        texture.mipmaps = []
        texture.generateMipmaps = true
        texture.minFilter = THREE.LinearMipmapLinearFilter
      }
    }
    return { layout: new InterfaceFont(data), texture, spread: (data.atlas.spread || 1) / (picture?.fullWidth ?? FONT_SIZE) }
  }

  // ---- What is drawn ----

  private build() {
    const { nodes, sprites } = this.data!
    const placed = this.arranged!.nodes
    this.batches = []
    this.drawn = []
    this.content = null
    this.clips = []
    const alphas: number[] = []
    const depths: number[] = []
    const hidden: boolean[] = []
    /** Masks that are open, and what closes them. */
    const open: { until: number; close: () => void }[] = []
    const last = this.lastOf(nodes)

    nodes.forEach((node, i) => {
      while (open.length && open.at(-1)!.until < i) open.pop()!.close()
      const at = placed[i]
      if (!at) return
      const { parent } = node
      hidden[i] = !this.isOn(i) || (parent >= 0 && hidden[parent]!)
      if (hidden[i]) return
      const outer = parent < 0 ? 1 : node.isAlphaOwn ? 1 : alphas[parent]!
      // What someone turned on by hand, and the prefab itself, may be waiting to be faded in.
      alphas[i] = outer * (node.alpha === undefined ? 1 : node.alpha || 1)
      let clip = parent < 0 ? NO_CLIP : this.clips[parent]!
      const depth = parent < 0 ? 0 : depths[parent]!
      depths[i] = depth
      const draw = (step: Step, isHidden = false) => this.draw(node, i, at, alphas[i]!, clip, depth, step, isHidden, sprites)
      if (node.mask && node.graphic) {
        // It cuts with its picture alone, however see-through its color is.
        if (node.mask.isShown) draw(null)
        draw('in', true)
        depths[i] = depth + 1
        const own = clip
        open.push({ until: last[i]!, close: () => this.draw(node, i, at, 1, own, depth + 1, 'out', true, sprites) })
      } else if (node.graphic) draw(null)
      if (node.clip) {
        const [left, bottom, right, top] = boundsOf(at)
        clip = inside(clip, [left + node.clip[0], bottom + node.clip[1], right - node.clip[2], top - node.clip[3]])
      }
      this.clips[i] = clip
    })
    while (open.length) open.pop()!.close()
    this.upload()
  }

  /** The last node in each. */
  private lastOf(nodes: InterfaceNode[]) {
    const out = nodes.map((_, i) => i)
    for (let i = nodes.length - 1; i > 0; i--) {
      const { parent } = nodes[i]!
      if (parent >= 0) out[parent] = Math.max(out[parent]!, out[i]!)
    }
    return out
  }

  private batch(texture: THREE.Texture | null, mode: Mode, spread: number, depth: number, step: Step, isHidden: boolean) {
    const last = this.batches.at(-1)
    if (last && last.texture === texture && last.mode === mode && last.depth === depth && !step && !last.step) return last
    const made: Batch = { texture, mode, spread, depth, step, isHidden, vertices: [], count: 0 }
    this.batches.push(made)
    return made
  }

  private draw(node: InterfaceNode, index: number, at: PlacedNode, alpha: number, clip: Sides, depth: number, step: Step, isHidden: boolean, sprites: InterfaceData['sprites']) {
    const graphic = node.graphic!
    // A mask still cuts when it can't be seen itself.
    const strength = isHidden ? 1 : alpha
    const color: Color = isHidden ? [1, 1, 1, 1] : graphic.color
    const isSeen = color[3] * strength > 0.002 || !!node.gradient
    if (!isSeen && !step) return
    const pen = new Pen(at, clip, node.gradient)
    if (graphic.kind === 'text') {
      if (step) return
      const font = this.used[graphic.font]
      if (!font?.texture || !graphic.text) return
      this.repeat(node, graphic.color, (tint, dx, dy) => this.write(graphic, font, pen.moved(dx, dy), at, tint, strength, depth))
    } else {
      const sprite = graphic.kind === 'image' ? sprites[graphic.sprite] : undefined
      const source = this.ready.get(sprite?.texture ?? (graphic.kind === 'picture' ? (graphic.texture ?? '') : ''))
      // Something it should show couldn't be read.
      if (!source && (sprite || (graphic.kind === 'picture' && graphic.texture))) return
      const batch = this.batch(source?.texture ?? null, source?.mode ?? Mode.Plain, 0, depth, step, isHidden)
      this.repeat(step ? { ...node, shadows: undefined } : node, color, (tint, dx, dy) => {
        pen.moved(dx, dy).use(batch, tint, strength)
        if (graphic.kind === 'image') drawImage(pen, graphic, sprite, at.width, at.height)
        else if (graphic.kind === 'picture') {
          const [x, y, w, h] = graphic.part
          pen.quad(0, 0, at.width, at.height, x, y, x + w, y + h)
        } else {
          const [left, bottom, right, top] = graphic.widths
          const { width, height } = at
          pen.quad(0, height - top, width, height)
          pen.quad(0, 0, width, bottom)
          pen.quad(0, bottom, left, height - top)
          pen.quad(width - right, bottom, width, height - top)
        }
      })
    }
    if (isHidden || step === 'out') return
    this.drawn.push(index)
    const seen = inside(boundsOf(at), clip)
    if (seen[0] >= seen[2] || seen[1] >= seen[3]) return
    this.content = this.content ? [Math.min(this.content[0], seen[0]), Math.min(this.content[1], seen[1]), Math.max(this.content[2], seen[2]), Math.max(this.content[3], seen[3])] : seen
  }

  /** Its shadows and outlines first: the same again in one color, a bit to the side. */
  private repeat({ shadows }: Pick<InterfaceNode, 'shadows'>, color: Color, run: (tint: Color, dx: number, dy: number) => void) {
    for (const { color: tint, offset: [x, y], isOutline } of shadows ?? []) {
      const shade: Color = [tint[0], tint[1], tint[2], tint[3] * color[3]]
      for (const [dx, dy] of isOutline ? [[x, y], [x, -y], [-x, y], [-x, -y]] : [[x, y]]) run(shade, dx!, dy!)
    }
    run(color, 0, 0)
  }

  private write(text: InterfaceText, font: Font, pen: Pen, { width, height }: PlacedNode, tint: Color, alpha: number, depth: number) {
    const [left, bottom, right, top] = text.margin
    const inner = [width - left - right, height - top - bottom] as const
    const block = font.layout.place(text, inner[0], inner[1])
    const x0 = left + inner[0] * text.align[0]
    const y0 = height - top - (inner[1] - block.height) * text.align[1]
    const { glyphs, size: whole } = font.layout.atlas
    const batch = this.batch(font.texture, Mode.Letters, font.spread, depth, null, false)
    const slant = text.isItalic ? 0.2 : 0
    for (const glyph of block.glyphs) {
      const scale = glyph.size / whole
      const [u0, v0, u1, v1, x, y, w, h] = glyphs.subarray(glyph.at, glyph.at + GLYPH_SIZE) as unknown as number[]
      // The softness around a letter is outside of it.
      const more = Math.min(font.layout.atlas.spread, 6)
      const [mu, mv] = [(more * (u1! - u0!)) / w!, (more * (v1! - v0!)) / h!]
      const px = x0 + glyph.x + (x! - more) * scale
      const py = y0 - glyph.y + (y! - more) * scale
      const color: Color = glyph.color ? [...glyph.color, tint[3] * glyph.alpha] : [tint[0], tint[1], tint[2], tint[3] * glyph.alpha]
      pen.use(batch, color, alpha, glyph.isBold ? 0.03 : 0)
      pen.quad(px, py, px + (w! + 2 * more) * scale, py + (h! + 2 * more) * scale, u0! - mu, v0! - mv, u1! + mu, v1! + mv, slant)
    }
    if (block.rules.length) {
      pen.use(this.batch(null, Mode.Plain, 0, depth, null, false), tint, alpha)
      for (const [x, y, w, h] of block.rules) pen.quad(x0 + x, y0 - y - h, x0 + x + w, y0 - y)
    }
  }

  private clear() {
    for (const child of [...this.scene.children]) {
      this.scene.remove(child)
      if (child === this.back) continue
      const mesh = child as THREE.Mesh<THREE.BufferGeometry, THREE.ShaderMaterial>
      mesh.geometry.dispose()
      mesh.material.dispose()
    }
  }

  private upload() {
    this.clear()
    this.back.renderOrder = -1
    this.scene.add(this.back)
    this.batches.forEach((batch, order) => {
      if (!batch.count) return
      const data = new THREE.InterleavedBuffer(new Float32Array(batch.vertices), STRIDE)
      const geometry = new THREE.BufferGeometry()
      const attribute = (name: string, size: number, offset: number) => geometry.setAttribute(name, new THREE.InterleavedBufferAttribute(data, size, offset))
      attribute('position', 2, 0)
      attribute('uv', 2, 2)
      attribute('tint', 4, 4)
      attribute('clip', 4, 8)
      attribute('weight', 1, 12)
      geometry.setDrawRange(0, batch.count)
      const material = new THREE.ShaderMaterial({
        vertexShader: VERTEX,
        fragmentShader: FRAGMENT,
        uniforms: { source: { value: batch.texture }, mode: { value: batch.mode }, spread: { value: batch.spread }, least: { value: 0 }, view: { value: this.view } },
        transparent: true,
        depthTest: false,
        depthWrite: false,
        side: THREE.DoubleSide,
        blending: THREE.CustomBlending,
        blendSrc: THREE.OneFactor,
        blendDst: THREE.OneMinusSrcAlphaFactor,
      })
      if (batch.depth || batch.step) {
        material.stencilWrite = true
        material.stencilFunc = THREE.EqualStencilFunc
        material.stencilRef = batch.depth
        material.stencilZPass = batch.step === 'in' ? THREE.IncrementStencilOp : batch.step === 'out' ? THREE.DecrementStencilOp : THREE.KeepStencilOp
      }
      if (batch.step) {
        material.uniforms.least!.value = 0.5
        material.colorWrite = !batch.isHidden
      }
      const mesh = new THREE.Mesh(geometry, material)
      mesh.frustumCulled = false
      mesh.renderOrder = order
      this.scene.add(mesh)
    })
    this.batches = []
  }

  // ---- Looking at it ----

  private get size(): [number, number] {
    return this.fixed?.size ?? [this.canvas.clientWidth || 1, this.canvas.clientHeight || 1]
  }

  resize() {
    if (this.isFitted) this.fit()
    else this.render()
  }

  /** All that can be seen, as large as it goes. */
  fit() {
    this.isFitted = true
    const { data, arranged, content } = this
    if (!data || !arranged) return
    let area = content
    // What only waits next to the screen isn't part of the picture.
    const isVast = !!area && (area[2] - area[0] > VAST || area[3] - area[1] > VAST)
    if (area && arranged.screens.length === 1 && (arranged.isScreen[0] || isVast)) {
      const cut = inside(area, arranged.screens[0]!)
      if (cut[2] - cut[0] > 1 && cut[3] - cut[1] > 1) area = cut
    }
    area ??= arranged.screens[0] ?? [0, 0, 1, 1]
    const [width, height] = this.size
    const wide = Math.max(1e-3, area[2] - area[0])
    const high = Math.max(1e-3, area[3] - area[1])
    this.center = [(area[0] + area[2]) / 2, (area[1] + area[3]) / 2]
    this.zoom = Math.min((width * (1 - 2 * MARGIN)) / wide, (height * (1 - 2 * MARGIN)) / high)
    // Those on things in the world are measured in metres. The others would only get blurry.
    if (Math.max(wide, high) > IN_METRES) this.zoom = Math.min(this.zoom, 4)
    this.closest = Math.max(CLOSEST, this.zoom * 8)
    this.render()
  }

  /** `x` and `y` are where on the canvas it stays in place. */
  zoomBy(factor: number, x = this.size[0] / 2, y = this.size[1] / 2) {
    const before = this.placeAt(x, y)
    this.zoom = Math.min(this.closest, Math.max(0.02, this.zoom * factor))
    const after = this.placeAt(x, y)
    this.move(before[0] - after[0], before[1] - after[1])
  }

  /** By pixels of the page. */
  pan(dx: number, dy: number) {
    this.move(-dx / this.zoom, dy / this.zoom)
  }

  private move(x: number, y: number) {
    this.isFitted = false
    this.center = [this.center[0] + x, this.center[1] + y]
    this.render()
  }

  private placeAt(x: number, y: number): [number, number] {
    const [width, height] = this.size
    return [this.center[0] + (x - width / 2) / this.zoom, this.center[1] - (y - height / 2) / this.zoom]
  }

  /** The topmost thing under a point of the canvas, -1 for none. */
  nodeAt(x: number, y: number): number {
    const [px, py] = this.placeAt(x, y)
    for (let k = this.drawn.length - 1; k >= 0; k--) {
      const i = this.drawn[k]!
      const node = this.arranged?.nodes[i]
      const clip = this.clips[i]
      if (!node || !clip || px < clip[0] || py < clip[1] || px > clip[2] || py > clip[3]) continue
      const [a, b, c, d, e, f] = node.matrix
      const whole = a * d - b * c
      if (!whole) continue
      const u = (d * (px - e) - c * (py - f)) / whole
      const v = (a * (py - f) - b * (px - e)) / whole
      if (u >= 0 && v >= 0 && u <= node.width && v <= node.height) return i
    }
    return -1
  }

  /** Where a node is on the canvas, in pixels of the page. Null when it is turned off. */
  outline(index: number): { left: number; top: number; width: number; height: number } | null {
    const node = this.arranged?.nodes[index]
    if (!node) return null
    const [left, bottom, right, top] = boundsOf(node)
    const [width, height] = this.size
    return { left: (left - this.center[0]) * this.zoom + width / 2, top: height / 2 - (top - this.center[1]) * this.zoom, width: (right - left) * this.zoom, height: (top - bottom) * this.zoom }
  }

  /** How large a node got. */
  sizeOf(index: number): [number, number] | null {
    const node = this.arranged?.nodes[index]
    return node ? [node.width, node.height] : null
  }

  private render() {
    this.onMove()
    if (this.fixed) return this.paint()
    cancelAnimationFrame(this.frame)
    this.frame = requestAnimationFrame(() => this.paint())
  }

  private paint() {
    if (this.isDisposed) return
    const [width, height] = this.size
    const ratio = this.fixed ? 1 : Math.min(devicePixelRatio, 2)
    this.renderer.setPixelRatio(ratio)
    this.renderer.setSize(width, height, false)
    this.target.setSize(Math.max(1, Math.floor(width * ratio)), Math.max(1, Math.floor(height * ratio)))
    this.view.set(this.center[0], this.center[1], (2 * this.zoom) / width, (2 * this.zoom) / height)
    this.renderer.setRenderTarget(this.target)
    this.renderer.clear()
    this.renderer.render(this.scene, this.camera)
    this.renderer.setRenderTarget(null)
    this.renderer.render(this.outputScene, this.camera)
  }

  /** A picture of it, null when there is nothing to see. */
  async photograph(data: InterfaceData, isOn: (index: number) => boolean): Promise<Blob | null> {
    const isSeen = await this.show(data, isOn)
    return isSeen ? new Promise((resolve) => this.canvas.toBlob(resolve, 'image/webp', 0.9)) : null
  }

  dispose() {
    this.isDisposed = true
    cancelAnimationFrame(this.frame)
    this.clear()
    for (const { texture } of this.ready.values()) texture.dispose()
    for (const pending of this.fonts.values()) void pending.then((x) => x?.texture?.dispose())
    this.back.material.dispose()
    this.output.dispose()
    this.plane.dispose()
    this.target.dispose()
    this.renderer.dispose()
    this.renderer.forceContextLoss()
  }
}

/** Puts corners of rectangles into a batch. */
class Pen {
  private batch: Batch | null = null
  private color: Color = [1, 1, 1, 1]
  private alpha = 1
  private weight = 0
  private dx = 0
  private dy = 0

  constructor(
    private readonly at: PlacedNode,
    private readonly clip: Sides,
    private readonly gradient: InterfaceGradient | undefined
  ) {}

  moved(dx: number, dy: number) {
    this.dx = dx
    this.dy = dy
    return this
  }

  use(batch: Batch, color: Color, alpha: number, weight = 0) {
    Object.assign(this, { batch, color, alpha, weight })
  }

  vertex(x: number, y: number, u: number, v: number) {
    const [px, py] = pointOf(this.at, x + this.dx, y + this.dy)
    let [r, g, b, a] = this.color
    if (this.gradient) {
      const { from, to, isUpright } = this.gradient
      const part = isUpright ? 1 - y / (this.at.height || 1) : x / (this.at.width || 1)
      r *= from[0] + (to[0] - from[0]) * part
      g *= from[1] + (to[1] - from[1]) * part
      b *= from[2] + (to[2] - from[2]) * part
      a *= from[3] + (to[3] - from[3]) * part
    }
    const { vertices } = this.batch!
    vertices.push(px, py, u, v, toLight(r), toLight(g), toLight(b), a * this.alpha, this.clip[0], this.clip[1], this.clip[2], this.clip[3], this.weight)
    this.batch!.count++
  }

  quad(x0: number, y0: number, x1: number, y1: number, u0 = 0, v0 = 0, u1 = 1, v1 = 1, slant = 0) {
    if (x1 === x0 || y1 === y0) return
    const lean = slant * (y1 - y0)
    this.vertex(x0, y0, u0, v0)
    this.vertex(x1, y0, u1, v0)
    this.vertex(x1 + lean, y1, u1, v1)
    this.vertex(x0, y0, u0, v0)
    this.vertex(x1 + lean, y1, u1, v1)
    this.vertex(x0 + lean, y1, u0, v1)
  }
}

function drawImage(pen: Pen, image: InterfaceImage, sprite: InterfaceData['sprites'][number] | undefined, width: number, height: number) {
  if (!sprite) return drawFilled(pen, image, [0, 0, width, height], [0, 0, 1, 1])
  const [u0, v0, u1, v1] = sprite.part
  const [w, h] = sprite.size
  /** Units for each of its pixels. */
  const unit = 100 / sprite.pixelsPerUnit / image.density
  const hasBorder = sprite.border.some((x) => x > 0)
  if (hasBorder && (image.type === 1 || image.type === 2)) {
    const [left, bottom, right, top] = sprite.border
    // Edges that don't fit next to each other get smaller.
    const across = Math.min(1, width / ((left + right) * unit || 1))
    const up = Math.min(1, height / ((bottom + top) * unit || 1))
    const xs = [0, left * unit * across, width - right * unit * across, width]
    const ys = [0, bottom * unit * up, height - top * unit * up, height]
    const us = [0, left / w, 1 - right / w, 1].map((x) => u0 + (u1 - u0) * x)
    const vs = [0, bottom / h, 1 - top / h, 1].map((x) => v0 + (v1 - v0) * x)
    for (let x = 0; x < 3; x++) {
      for (let y = 0; y < 3; y++) {
        if (x === 1 && y === 1 && !image.hasCenter) continue
        pen.quad(xs[x]!, ys[y]!, xs[x + 1]!, ys[y + 1]!, us[x], vs[y], us[x + 1], vs[y + 1])
      }
    }
    return
  }
  if (image.type === 2) {
    const [tw, th] = [w * unit, h * unit]
    if (tw > 0 && th > 0 && Math.ceil(width / tw) * Math.ceil(height / th) <= MOST_TILES) {
      for (let x = 0; x < width - 0.001; x += tw) {
        for (let y = 0; y < height - 0.001; y += th) {
          const [pw, ph] = [Math.min(1, (width - x) / tw), Math.min(1, (height - y) / th)]
          pen.quad(x, y, x + tw * pw, y + th * ph, u0, v0, u0 + (u1 - u0) * pw, v0 + (v1 - v0) * ph)
        }
      }
      return
    }
  }
  if (image.isCover && w && h && width && height) {
    const scale = Math.max(width / w, height / h)
    const [cu, cv] = [((u1 - u0) * (1 - width / (w * scale))) / 2, ((v1 - v0) * (1 - height / (h * scale))) / 2]
    return pen.quad(0, 0, width, height, u0 + cu, v0 + cv, u1 - cu, v1 - cv)
  }
  let area: Sides = [0, 0, width, height]
  if (image.isAspectKept && w && h) {
    const scale = Math.min(width / w, height / h)
    area = [(width - w * scale) / 2, (height - h * scale) / 2, (width + w * scale) / 2, (height + h * scale) / 2]
  }
  drawFilled(pen, image, area, sprite.part)
}

/** Only a part of it, like a bar or a dial. */
function drawFilled(pen: Pen, { type, fill: { method, amount, origin, isClockwise } }: InterfaceImage, [x0, y0, x1, y1]: Sides, [u0, v0, u1, v1]: Sides) {
  if (type !== 3 || amount >= 1) return pen.quad(x0, y0, x1, y1, u0, v0, u1, v1)
  if (amount <= 0) return
  const spot = (x: number, y: number) => pen.vertex(x0 + (x1 - x0) * x, y0 + (y1 - y0) * y, u0 + (u1 - u0) * x, v0 + (v1 - v0) * y)
  const part = (a: number, b: number, c: number, d: number) => {
    for (const [x, y] of [[a, b], [c, b], [c, d], [a, b], [c, d], [a, d]]) spot(x!, y!)
  }
  if (method === 0) return origin ? part(1 - amount, 0, 1, 1) : part(0, 0, amount, 1)
  if (method === 1) return origin ? part(0, 1 - amount, 1, 1) : part(0, 0, 1, amount)
  // Around a corner, the middle of a side, or the center. Those start at the bottom and go against the clock.
  const turns = [0.25, 0.5, 1][method - 2] ?? 1
  const [cx, cy] = method === 2 ? [[0, 0], [0, 1], [1, 1], [1, 0]][origin]! : method === 3 ? [[0.5, 0], [0, 0.5], [0.5, 1], [1, 0.5]][origin]! : [0.5, 0.5]
  // Clockwise from the top, in parts of a turn.
  const first = method === 2 ? origin * 0.25 : method === 3 ? 0.75 + origin * 0.25 : [0.5, 0.25, 0, 0.75][origin]!
  const start = isClockwise ? first : method === 4 ? first - amount : first + turns * (1 - amount)
  const steps = 64
  const edge = (k: number): [number, number] => {
    const angle = (start + (turns * amount * k) / steps) * 2 * Math.PI
    const [dx, dy] = [Math.sin(angle), Math.cos(angle)]
    const reach = Math.min(dx > 1e-9 ? (1 - cx!) / dx : dx < -1e-9 ? -cx! / dx : Infinity, dy > 1e-9 ? (1 - cy!) / dy : dy < -1e-9 ? -cy! / dy : Infinity)
    return [cx! + dx * reach, cy! + dy * reach]
  }
  for (let k = 0; k < steps; k++) {
    spot(cx!, cy!)
    spot(...edge(k))
    spot(...edge(k + 1))
  }
}

/** What shows before anyone turned something on or off. */
export const isShownFirst = ({ parent, isActive, isCanvasOff, alpha }: InterfaceNode) => parent < 0 || (isActive && !isCanvasOff && alpha !== 0)
