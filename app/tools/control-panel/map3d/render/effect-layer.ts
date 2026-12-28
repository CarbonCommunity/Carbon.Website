import * as THREE from 'three'
import { randomFrom } from '../../../map-editor/terrain/noise'
import type { AssetClient } from '../../../rust-files/client'
import { type EffectData, splitEffect } from '../../../rust-files/effect'
import { ModelAssets } from '../../../rust-files/render/model-assets'
import { ParticleLook } from '../../../rust-files/render/particle-look'
import { ParticleEffect, type ShapeMesh, withRandom } from '../../../rust-files/render/particles'
import { splitSkin } from '../../../rust-files/skin'
import type { MapScene } from './map-scene'
import type { HeldShape } from './shapes'

/** Effects farther away than this don't play (m). */
const RANGE = 160
/** The most that play at once. The closest go first. */
const MOST = 24
/** The same for the fires and smoke of what is something else besides. Most of them only show close by. */
const MOST_PARTS = 64
/** Those the game doesn't say how far to show. */
const PART_RANGE = 100
const MOST_RANGE = 250
/** How far from its middle a prefab may have something (m), until that is known. */
const LARGEST = 400
/** Systems this close to each other are chosen together (m). */
const CLOSE = 5
/** These have been going on for a while when people get there (s). */
const HEAD_START = 5
/** How often the closest are looked for (ms). */
const LOOK_EVERY = 300
/** Between one round of an effect and the next (s). */
const PAUSE = 0.6
/** A slow frame doesn't make things jump (s). */
const MAX_FRAME = 0.1
const TEXTURE_SIZE = 512
const SEED = 7
/** How bright the sun and the sky are together at noon. */
const NOON = 7
const brightness = ({ r, g, b }: THREE.Color) => r * 0.2126 + g * 0.7152 + b * 0.0722

/** One prefab's particles. All places it stands at show the same ones. */
class Playing {
  private readonly fars: (number | undefined)[]
  private readonly copies = new Map<THREE.Object3D, THREE.Mesh[]>()
  private rested = 0

  constructor(
    private readonly particles: ParticleEffect,
    private readonly looks: ParticleLook[],
    /** Starts over when it is done. */
    private readonly isRepeated: boolean
  ) {
    this.fars = looks.map((x) => x.system.data.far)
  }

  get isUsed() {
    return this.copies.size > 0
  }

  copy() {
    const root = new THREE.Group()
    root.matrixAutoUpdate = false
    const meshes = this.looks.map(({ mesh }) => {
      const own = new THREE.Mesh(mesh.geometry, mesh.material)
      own.frustumCulled = false
      own.renderOrder = mesh.renderOrder
      own.matrixAutoUpdate = false
      return own
    })
    root.add(...meshes)
    this.copies.set(root, meshes)
    return root
  }

  /** Its middle, for those that have parts that only show close by. */
  spot: THREE.Vector3 | null = null

  drop(root: THREE.Object3D) {
    root.removeFromParent()
    this.copies.delete(root)
  }

  /** Goes on without anyone watching. */
  skip(seconds: number) {
    for (let time = 0; time < seconds; time += MAX_FRAME) this.particles.advance(MAX_FRAME)
  }

  /** What it looks like at a moment is the same every time: how many steps from its start that is, and the random numbers it goes on with. */
  private held: { steps: number; numbers: () => number } | null = null

  private hold(at: number) {
    const wanted = Math.round((at + (this.isRepeated ? 0 : HEAD_START)) / MAX_FRAME)
    if (this.held?.steps === wanted) return
    const isNew = !this.held || this.held.steps > wanted
    const held = isNew ? (this.held = { steps: 0, numbers: randomFrom(SEED) }) : this.held!
    withRandom(held.numbers, () => {
      if (isNew) {
        this.rested = 0
        this.particles.restart()
      }
      for (; held.steps < wanted; held.steps++) this.step(MAX_FRAME)
    })
  }

  private step(seconds: number) {
    this.particles.advance(seconds)
    if (this.isRepeated && this.particles.isFinished) {
      this.rested += seconds
      if (this.rested > PAUSE) {
        this.rested = 0
        this.particles.restart()
      }
    }
  }

  /** Goes on for so long, or stands still at `still` seconds. */
  advance(seconds: number, still: number | null, camera: THREE.Vector3, daylight: number) {
    if (still !== null) this.hold(still)
    else {
      this.held = null
      this.step(seconds)
    }
    // What is in front of what goes by the closest one.
    let eye: THREE.Vector3 | null = null
    let near = Infinity
    for (const root of this.copies.keys()) {
      const far = SPOT.setFromMatrixPosition(root.matrixWorld).distanceToSquared(camera)
      if (far < near && Math.abs(root.matrixWorld.determinant()) > 1e-9) [near, eye] = [far, root.worldToLocal(camera.clone())]
    }
    if (!eye) return
    for (const look of this.looks) look.update(eye, daylight)
    for (const [root, meshes] of this.copies) {
      const far = this.spot ? this.spot.clone().applyMatrix4(root.matrixWorld).distanceTo(camera) : 0
      meshes.forEach((x, i) => (x.visible = this.looks[i].mesh.visible && far < (this.fars[i] ?? Infinity)))
    }
  }

  dispose() {
    for (const root of [...this.copies.keys()]) this.drop(root)
    for (const look of this.looks) look.dispose()
  }
}

const SPOT = new THREE.Vector3()

export interface PlacedEffect {
  key: number
  path: string
  matrix: () => THREE.Matrix4
  position: readonly number[]
}

/** Something that isn't part of the map, and moves. Its matrix is followed. */
export interface MovingEffect {
  key: string
  path: string
  matrix: THREE.Matrix4
}

/** Some of the particles of a prefab that is something else besides. */
interface Part {
  data: EffectData
  center: THREE.Vector3
  range: number
  playing: Playing | null
  isRead: boolean
}

/** Puts what belongs together or is close to each other together. */
function partsOf(effect: EffectData): Part[] {
  const parts: Part[] = []
  for (const data of splitEffect(effect)) {
    if (!data.systems.some((x) => x.look)) continue
    const center = new THREE.Vector3().setFromMatrixPosition(new THREE.Matrix4().fromArray(data.systems[0].matrix))
    const range = Math.min(MOST_RANGE, Math.max(...data.systems.map((x) => x.far ?? PART_RANGE)))
    const near = parts.find((x) => x.center.distanceTo(center) < CLOSE)
    if (!near) {
      parts.push({ data, center, range, playing: null, isRead: false })
      continue
    }
    const before = near.data.systems.length
    near.data = { sounds: [], systems: [...near.data.systems, ...data.systems.map((x) => ({ ...x, subs: x.subs.map((s) => ({ ...s, system: s.system + before })) }))] }
    near.range = Math.max(near.range, range)
  }
  return parts
}

/** Smoke, sparks and dust: prefabs that are nothing else, like those named fx, and the fires of all others. */
export class EffectLayer {
  readonly group = new THREE.Group()
  private readonly assets: ModelAssets
  private readonly known = new Map<string, Promise<Playing | null>>()
  private readonly ready = new Map<string, Playing>()
  /** What plays where, by the key of the object. */
  private readonly shown = new Map<number, { path: string; root: THREE.Object3D }>()
  private readonly parts = new Map<string, Part[] | null>()
  private readonly shownParts = new Map<string, { playing: Playing; root: THREE.Object3D; follows: THREE.Matrix4 | null }>()
  private loading = 0
  private isOn = true
  private looked = -Infinity
  private isGone = false

  constructor(
    private readonly client: AssetClient,
    private readonly scene: MapScene,
    private readonly onNews: () => void
  ) {
    this.group.name = 'Effects'
    this.assets = new ModelAssets(scene.renderer, client, TEXTURE_SIZE)
  }

  /** Nothing is on its way that would change the picture. */
  get isSettled() {
    return !this.isOn || (this.loading === 0 && this.looked > -Infinity)
  }

  setOn(isOn: boolean) {
    if (this.isOn === isOn) return
    this.isOn = this.group.visible = isOn
    this.looked = -Infinity
    this.onNews()
  }

  /** Whether there is something to see of it, as far as is known. */
  has(path: string) {
    return this.isOn && this.ready.has(path)
  }

  read(path: string) {
    let pending = this.known.get(path)
    if (!pending) {
      pending = this.load(path).catch(() => null)
      this.known.set(path, pending)
      void pending.then((x) => {
        if (!x) return
        if (this.isGone) return x.dispose()
        this.ready.set(path, x)
        this.looked = -Infinity
        this.onNews()
      })
    }
    return pending
  }

  private async load(path: string) {
    const data = await this.client.effect(path)
    return data && this.make(data, true)
  }

  private async make(data: EffectData, isRepeated: boolean) {
    const systems = data.systems.filter((x) => x.look)
    if (!systems.length) return null
    const meshKeys = new Set(data.systems.flatMap((x) => [x.look?.mesh, x.shape?.mesh].filter((m) => m != null)))
    const materialKeys = new Set(systems.map((x) => x.look!.material))
    const [meshes, materials] = await Promise.all([
      Promise.all([...meshKeys].map(async (key) => [key, await this.assets.mesh(key)] as const)).then((x) => new Map(x)),
      Promise.all([...materialKeys].map(async (key) => [key, await this.client.material(key).catch(() => null)] as const)).then((x) => new Map(x)),
    ])
    if (this.isGone) return null
    const particles = new ParticleEffect(data, new Map<string, ShapeMesh>([...meshes].flatMap(([key, x]) => (x ? [[key, x.data] as const] : []))))
    const looks = particles.systems.flatMap((system) => {
      const { look } = system.data
      const material = look && materials.get(look.material)
      const made = material && ParticleLook.make(system, material, look.mesh ? (meshes.get(look.mesh) ?? null) : null, (key, linear) => this.assets.loose(key, linear))
      return made ? [made] : []
    })
    await Promise.all(looks.flatMap((x) => x.loading))
    return looks.length ? new Playing(particles, looks, isRepeated) : null
  }

  /** What moves by itself, and may have particles. */
  moving: () => Iterable<MovingEffect> = () => []

  /** Whether a prefab has particles, as far as is known. */
  emits(path: string) {
    return this.isOn && !!this.parts.get(splitSkin(path).name)?.length
  }

  /** One that can be moved around freely, like those of `Shapes`. */
  async hold(path: string): Promise<HeldShape | null> {
    const playing = await this.read(path)
    if (!playing || this.isGone || !this.isOn) return null
    const object = playing.copy()
    return { object, casters: [], place: () => {}, release: () => playing.drop(object) }
  }

  /** Call when something else is placed than before. */
  change() {
    this.looked = -Infinity
  }

  /** Call every frame. */
  update(seconds: number, placed: () => Iterable<PlacedEffect>) {
    if (!this.isOn) return
    const now = performance.now()
    if (this.scene.isFilming || now - this.looked > LOOK_EVERY) {
      this.looked = now
      if (this.ready.size) this.choose(placed())
      this.chooseParts()
    }
    for (const { root, follows } of this.shownParts.values()) {
      if (!follows) continue
      root.matrix.copy(follows)
      root.matrixWorldNeedsUpdate = true
    }
    const { sunColor, ambient } = this.scene.environment.volumetricInput
    const daylight = Math.min(1, Math.max(0.03, (brightness(sunColor) + brightness(ambient)) / NOON))
    const still = this.scene.still?.at ?? null
    for (const playing of this.ready.values()) if (playing.isUsed) playing.advance(Math.min(seconds, MAX_FRAME), still, this.scene.camera.position, daylight)
    for (const parts of this.parts.values()) for (const { playing } of parts ?? []) if (playing?.isUsed) playing.advance(Math.min(seconds, MAX_FRAME), still, this.scene.camera.position, daylight)
  }

  /** The fires and smoke of barrels, monuments and everything else that is close by. */
  private chooseParts() {
    const { loader, camera } = this.scene
    const eye = new THREE.Vector3(camera.position.x, camera.position.y, -camera.position.z)
    const close: { key: string; far: number; part: Part; matrix: THREE.Matrix4; follows: THREE.Matrix4 | null }[] = []
    /** Those of one prefab at one place. False while it isn't known what it has. */
    const take = (path: string, m: ArrayLike<number>, name: string, follows: THREE.Matrix4 | null) => {
      const parts = this.parts.get(path)
      if (parts === null) return true
      const away = Math.hypot(m[12] - eye.x, m[13] - eye.y, m[14] - eye.z)
      // Monuments reach far from their middle.
      if (away > MOST_RANGE + (parts ? Math.max(0, ...parts.map((x) => x.center.length())) * 2 : LARGEST)) return true
      if (!parts) {
        this.readParts(path)
        return false
      }
      const matrix = follows ?? new THREE.Matrix4().fromArray(m as number[])
      parts.forEach((part, i) => {
        const far = SPOT.copy(part.center).applyMatrix4(matrix).distanceTo(eye)
        if (far < part.range) close.push({ key: `${path}#${i}@${name}`, far, part, matrix, follows })
      })
      return true
    }
    for (const { path: look, placements, isBare } of loader?.emitting ?? []) {
      if (isBare) continue
      const path = splitSkin(look).name
      if (this.parts.get(path) === null) continue
      for (const { matrix: m } of placements) if (!take(path, m, `${m[12].toFixed(2)},${m[13].toFixed(2)},${m[14].toFixed(2)}`, null)) break
    }
    for (const { key, path, matrix } of this.moving()) take(splitSkin(path).name, matrix.elements, key, matrix)
    close.sort((a, b) => a.far - b.far)
    const wanted = new Map(close.slice(0, this.scene.isFilming ? Infinity : MOST_PARTS).map((x) => [x.key, x]))
    for (const [key, { playing, root }] of this.shownParts) {
      if (wanted.has(key)) continue
      playing.drop(root)
      this.shownParts.delete(key)
    }
    for (const [key, { part, matrix, follows }] of wanted) {
      if (!part.playing) {
        this.readPart(part)
        continue
      }
      let own = this.shownParts.get(key)
      if (!own) {
        own = { playing: part.playing, root: part.playing.copy(), follows }
        this.shownParts.set(key, own)
        this.group.add(own.root)
      }
      own.follows = follows
      own.root.matrix.copy(matrix)
      own.root.matrixWorldNeedsUpdate = true
    }
  }

  private readParts(path: string) {
    this.parts.set(path, [])
    void this.busy(async () => {
      const data = await this.client.effect(path, true).catch(() => null)
      const parts = data && partsOf(data)
      this.parts.set(path, parts?.length ? parts : null)
    })
  }

  private readPart(part: Part) {
    if (part.isRead) return
    part.isRead = true
    void this.busy(async () => {
      const playing = await this.make(part.data, false).catch(() => null)
      if (this.isGone) return playing?.dispose()
      if (!playing) return
      playing.spot = part.center
      playing.skip(HEAD_START)
      part.playing = playing
    })
  }

  private async busy(work: () => Promise<unknown>) {
    this.loading++
    try {
      await work()
    } finally {
      this.loading--
      this.looked = -Infinity
    }
  }

  private choose(placed: Iterable<PlacedEffect>) {
    const { x, y, z } = this.scene.camera.position
    const close: { far: number; one: PlacedEffect }[] = []
    for (const one of placed) {
      const far = Math.hypot(one.position[0] - x, one.position[1] - y, one.position[2] + z)
      if (far < RANGE) close.push({ far, one })
    }
    close.sort((a, b) => a.far - b.far)
    const wanted = new Map(close.slice(0, this.scene.isFilming ? Infinity : MOST).map(({ one }) => [one.key, one]))
    for (const [key, { path, root }] of this.shown) {
      if (wanted.get(key)?.path === path) continue
      this.ready.get(path)?.drop(root)
      this.shown.delete(key)
    }
    for (const [key, { path, matrix }] of wanted) {
      let own = this.shown.get(key)
      if (!own) {
        own = { path, root: this.ready.get(path)!.copy() }
        this.shown.set(key, own)
        this.group.add(own.root)
      }
      own.root.matrix.copy(matrix())
      own.root.matrixWorldNeedsUpdate = true
    }
  }

  dispose() {
    this.isGone = true
    for (const x of this.ready.values()) x.dispose()
    this.ready.clear()
    for (const parts of this.parts.values()) for (const { playing } of parts ?? []) playing?.dispose()
    this.parts.clear()
    this.shownParts.clear()
    this.shown.clear()
    this.assets.dispose()
    this.group.removeFromParent()
  }
}
