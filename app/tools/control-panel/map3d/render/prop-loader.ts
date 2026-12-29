import * as THREE from 'three'
import type { AssetClient } from '../../../rust-files/client'
import type { PrefabSet } from '../world/map-data'
import type { MaterialData } from '../../../rust-files/unity/material'
import type { MeshData } from '../../../rust-files/unity/mesh'
import type { ColliderData, RenderItem, TemplateData } from '../../../rust-files/unity/scene-extract'
import { type FrameBudget, WorkPriority } from './frame-budget'
import { createTexture, dropPixels, type GpuCaps, textureBytes } from '../../../rust-files/render/gpu-textures'
import { type MaterialEntry, MaterialFactory, type TerrainSharedUniforms } from '../../../rust-files/render/material-factory'
import type { PathResources } from './path-renderer'
import { createLodState, indexLods, isStandIn, lodBand, type LodState, mergedCull, TIER_STANDIN, TIERS } from './prop-lod'
import { EnvironmentVolumes, placeVolume } from './environment-volumes'
import { LocalLights } from './local-lights'
import type { MotionLayer } from './motion-layer'
import { BURIED_RANGE, type Owner, type PendingContent, type Placement, type PropRenderer } from './prop-renderer'
import type { ShaderWarmup } from './shader-warmup'
import { stageMemory } from './memory-budget'
import type { Stage } from './stage'
import { mergedBytes, type MergeRequest, STATIC_CELL, staticCellKey } from '../../../rust-files/render/static-merge'
import type { TerrainField } from './terrain-field'

/** How long to wait before reading again what could not be read (ms). */
const READ_WAITS = [300, 1500]
/** Prefabs placed at least this many times are instanced; rarer ones (monuments) are merged. */
const INSTANCE_THRESHOLD = 3
/** ...except big ones, which would take thousands of draws of a few instances each: only from this many on. */
const BIG_PREFAB = 60
const BIG_THRESHOLD = 30
/** What a server has there comes and goes one by one, which only takes placing when it's instanced. Not for whole ships. */
const MOST_LIVE_ITEMS = 400
const CONCURRENCY = 6
/** With room in the memory more load at once, one for this many bytes: what is on its way isn't counted yet. */
const ROOM_FOR_ONE = 64 * 1024 * 1024
const CONCURRENCY_MOST = 48
/** More of what is loaded already has nothing to read, so many go in at a time. */
const COPIES = 96
/** While people wait, merges have places of their own: they take long, and everything else would wait behind them. */
const MERGES_WAITING = 28
const STAGE_COPIES = 1500
/** With little of the memory budget left, fewer load at once: what is on its way isn't counted yet. */
const CONCURRENCY_TIGHT = 2
const TIGHT = 0.8
/** Over the memory budget, the farthest content goes until this much of it is in use. */
const TRIM_TO = 0.8
/** How far the reach shrinks at a time to get there. */
const TRIM_STEP = 0.95
/**
 * A chunk whose merged geometry alone takes this much of it goes first, and stays out: its textures take
 * about as much again, and everything else would have to go for it.
 */
const TOO_BIG = 0.4
/** Below this much of it, content farther away may load again. Above TRIM_TO, or it never would after a trim... */
const GROW_BELOW = 0.87
/**
 * ...after this long (ms), twice as long each time memory runs out around the same place (m), so the same
 * content doesn't keep coming and going.
 */
const GROW_WAIT = 4000
const GROW_WAIT_MAX = 120_000
const SAME_PLACE = 60
/** With this much of the budget in use, textures only seen from afar are kept smaller: they are most of it. */
const SHARP_BELOW = 0.4
/** Up to here (m) textures are full size, up to the second half that, beyond it a quarter, but never under the least (px). */
const TEXTURE_NEAR = 90
const TEXTURE_MIDDLE = 280
const TEXTURE_LEAST = 256
/** In pictures and videos a texture is taken to cover this much (m), or all of what it is on if that is larger. Hardly any covers more, so none looks blurred. */
const TEXTURE_SPAN = 48
/** From this tier on content is coarse. Up to this far (m) it counts as nearer than it is when memory is short. */
const COARSE_TIER = 2
const COARSE_KEPT = 600
const COARSE_WEIGHT = 0.25
/** Textures changing size at a time. */
const RESIZES = 6
const STAGE_RESIZES = 24
/** Placements stream in square cells this big (a multiple of the prop renderer's static cell). */
const STREAM_CELL = 96
/** Prefabs placed this close may reach the walker: they are read whatever the reach, and waited for. */
const SOLID_REACH = 300
/** Content starts loading a little before it would come into view... */
const LOAD_MARGIN = 1.15
const LOAD_PAD = 30
/** ...and unloads well after it went out of view, so moving back and forth doesn't reload it. */
const UNLOAD_MARGIN = 1.5
const UNLOAD_PAD = 100
/** With less than this part of the memory in use it stays anyway: coming back is free then. */
const KEEP_BELOW = 0.7
/** For a scene of a video there may be much more to come. */
const STAGE_KEEP_BELOW = 0.35
/** All of the map may take this much of it ahead of time. The rest is for the detail around the camera. */
const ALL_FILL = 0.6
/** What came in like that stays until this much is in use, and then the farthest goes first. */
const ALL_KEEP = 0.85
/** What isn't near the camera waits as if it were this much farther away (m), once more for each finer tier. */
const ALL_PAD = 20_000
/** Reading what the prefabs are made of is about this part of the wait, and what is far away the next one. The rest is for the detail around the camera. */
const ALL_READING = 0.1
const ALL_FAR = 0.65
/** More always turns up on the way: so many are counted on top of what is known to be left, far away and near, or the bar would run ahead. */
const ALL_MORE = 2000
const NEAR_MORE = 200
/** What is on its way may fill the memory up to here for a scene, or while people wait. */
const PATIENT_FILL = 0.97
/** With this much in use and more to come, it won't fit. */
const STAGE_FULL = 0.9
/** With this much of it in use, how much all of a stage takes can be guessed from what is there, and this many times the budget is surely too much. */
const STAGE_GUESS = 0.4
const STAGE_OVER = 1.2
/** Close to full, the guess is good, and has to stay below this. */
const STAGE_MOST = 0.97
/** Off-screen content waits behind on-screen content as if it were this much farther away. */
const OFFSCREEN_WEIGHT = 2.5
const OFFSCREEN_PAD = 150
/** Close-up detail waits for coarser content as if it were this much farther away, so everything is there first. */
const TIER_PAD = [250, 100, 0, 0]
/** Placements worked into cells at a time. */
const PLACE_STEP = 1500
/** How often the load order is worked out again (ms): when the camera moves, while loading, after news. */
const PLAN_MOVED = 150
const PLAN_ACTIVE = 500
const PLAN_DIRTY = 250
const PLAN_STEP = 12
/** Turning a prefab into chunks gets this long at a time (ms). */
const EXPAND_TIME = 2
/** Chunks looked at between checks of the time, and the most a frame spends on it (ms), less while the camera moves. */
const PLAN_BATCH = 256
const PLAN_TIME = 1.2
const PLAN_TIME_MOVING = 0.6
/** The same where nobody waits for the next frame. */
const PLAN_TIME_STAGE = 30
/** Content is loaded for where the camera is going to be: this much later (s), but no farther ahead than this (m). */
const AHEAD_TIME = 1.5
const AHEAD_MOST = 220
/** How fast the speed that goes by follows the camera's own (1/s). */
const AHEAD_EASE = 5
/** Chunks and materials that go at a time, as long as memory isn't short. */
const UNLOAD_MOST = 40
const DISPOSE_MOST = 12
/** How often textures are looked through for ones of the wrong size (ms). */
const RESIZE_TIME = 700
/** News of the loading reaches the page at most this often (ms): every piece of it would lay the page out again. */
const REPORT_TIME = 150
/** With its parts' middles this far under the ground, a chunk not loaded yet is taken to be under it. */
const BURIED_DEPTH = 9
/** Closer to a camera under the ground than this (m), large rocks from the surface may reach down to it: this much higher ones count too. */
const CEILING_NEAR = 60
const CEILING_ROOM = 15
/** Things on the land may be this much lower than it (m). */
const SUNK = 3
/** Meshes nothing holds stay cached up to this many bytes, newest kept, for the next cells that use them. */
const IDLE_MESH_BYTES = 96 * 1024 * 1024
/**
 * Materials nothing uses are disposed (with their textures) only after this long (ms): after a jump,
 * the new area usually needs many of the same ones, which then don't have to be read and compiled again.
 */
const MATERIAL_GRACE = 5000

/** What was replaced goes after this long (ms), even when the new content isn't there yet. */
const REPLACE_TIME = 4000
/** Nothing waits longer than this for the picture to show it (ms): there may be none while the page is hidden. */
const SWAP_TIME = 1000
/** Times a prefab that couldn't be read gets its turn again before it counts as having nothing to draw. */
const READ_TURNS = 6
/** Nobody waits longer than this for a prefab to get its materials (ms). */
const TEXTURED_TIME = 20_000

export interface LoadProgress {
  label: string
  done: number
  total: number
  missing: number
}

export interface MemoryUse {
  used: number
  budget: number
  /** Part of the draw distances that content loads in: 1 unless memory is short. */
  reach: number
}

const STREAM_LABEL = 'Loading nearby objects'
const IDENTITY = new THREE.Matrix4().elements

/** One prefab's content: its template, and where it is placed. */
interface StreamGroup {
  /** Prefab path, or null for a level scene (whose template is known up front). */
  path: string | null
  isLive: boolean
  template: TemplateData | null
  instanced: boolean
  missing: boolean
  /** Bumped whenever something that changes its chunks' draw range becomes known. */
  version: number
  /** Its template is being read. */
  busy: boolean
  /** Its placements per cell, before the template is known. */
  seeds: Chunk[]
  /** Tiers one chunk of which was loaded: more of the same only takes placing. */
  seen: boolean[]
  /** How many of its chunks were loaded, and how many of those turned out to be under the ground. */
  known: number
  buried: number
  /** Farness of its chunk nearest to the camera, per tier, as of the last plan. */
  nearest: number[]
  /** Its chunks by the cell their placements are in, for when those change. */
  homes: Map<number, Chunk[]>
  /** Whether it is instanced was settled. */
  isSettled: boolean
}

/**
 * The unit content is loaded and unloaded in: one tier (see prop-lod.ts) of what one group has in one
 * stream cell. Before the group's template is known, a seed: the placements in that cell.
 */
interface Chunk {
  /** Owner id in the prop renderer. */
  id: number
  group: StreamGroup
  /** The items of its tier, null for a seed. */
  template: TemplateData | null
  tier: number
  lod: LodState
  placements: Placement[]
  /** Merged chunks: lowest and highest LOD centre per static cell, the same for every tier. */
  cells?: Map<number, [number, number]>
  min: THREE.Vector3
  max: THREE.Vector3
  /** How far content can sit outside min..max. */
  extent: number
  maxScale: number
  state: 'pending' | 'loading' | 'loaded' | 'gone'
  /** Its shaders are compiled. Until then it can't be unloaded: three.js never finishes compiling for a disposed material. */
  ready: boolean
  /** Bytes of its merged geometry, 0 for instanced chunks. */
  bytes: number
  /** Doesn't fit in the memory budget next to anything else. */
  tooBig: boolean
  /** Merged chunks: the box its parts' LOD centres are in, as wide as its cell. */
  area?: number[]
  /** All of it is under the ground, so it only matters close by. Known once it was loaded, null before. */
  isBuried: boolean | null
  /** In the pending list (pending or loading chunks). */
  listed: boolean
  /** Meshes and materials a loaded chunk holds on to. */
  meshKeys: string[]
  materialKeys: string[]
  range: number
  rangeVersion: number
  rangeSettings: number
  /** Until the camera has travelled this far it can't come into range (see `travelled`). */
  sleepsUntil: number
  home: number
  /** What it is a part of, once the prefab was read. */
  from: Chunk | null
  /** Something else took its place: it goes as soon as it can. */
  isDropped: boolean
}

/** Placed prefabs with colliders. */
interface Solid {
  seed: Chunk
  template: TemplateData
  placements: Placement[]
  min: THREE.Vector3
  max: THREE.Vector3
  extent: number
}

function itemScale(item: RenderItem) {
  const m = item.matrix
  return Math.max(Math.hypot(m[0], m[1], m[2]), Math.hypot(m[4], m[5], m[6]), Math.hypot(m[8], m[9], m[10]))
}

const extents = new WeakMap<TemplateData, number>()

function templateExtent(template: TemplateData) {
  const known = extents.get(template)
  if (known !== undefined) return known
  let extent = 0
  for (const item of template.items) {
    extent = Math.max(extent, Math.hypot(...item.lodCenter), Math.hypot(item.matrix[12], item.matrix[13], item.matrix[14]))
  }
  extents.set(template, extent)
  return extent
}

function meshBytes(mesh: MeshData) {
  let bytes = 0
  for (const array of [mesh.positions, mesh.normals, mesh.colors8, mesh.uv0, mesh.uv1, mesh.indices]) {
    bytes += array?.byteLength ?? 0
  }
  return bytes
}

const meshKeysOf = (template: TemplateData) => [...new Set(template.items.map((i) => i.mesh))]
/** Materials of the items that show (a visibilityMask): the other biomes' textures stay unread. */
const materialKeysOf = ({ items }: TemplateData, visible: Uint8Array) => {
  const shown = new Set<RenderItem>()
  visible.forEach((v, i) => v && shown.add(items[i % items.length]))
  return [...new Set([...shown].flatMap((i) => i.materials).filter((k): k is string => !!k))]
}

/** The game leaves out the shapes that cast a tree's shadow from 40 m on. From above, those trees would stand there without a shadow. */
const everCasting = (item: RenderItem): RenderItem => (item.isShadowOnly && (item.lodChain ?? -1) < 0 ? { ...item, lodMax: Infinity, lodCull: undefined } : item)

/**
 * Streams prefab content from the asset workers into the prop renderer as the camera comes near it,
 * and takes it out again once the camera is well past it.
 *
 * Loading runs in passes so the render thread never stalls: meshes decode in the geometry worker,
 * monuments merge in merge workers, objects enter the scene within a per-frame budget, stay hidden
 * until their shaders have compiled in the background, and then draw with placeholder textures.
 * Textures decode in their own worker and upload (budgeted, after any waiting geometry) to catch up. Placements are indexed per prefab and
 * cell; a cell loads once the camera is within the draw distance of the content in it (known once
 * its template and meshes are), on-screen cells first and nearest first. Meshes, materials and
 * textures are counted per loaded cell and freed when no loaded cell uses them.
 *
 * All of it stays under a memory budget. When it goes over, the content that matters least goes: what is
 * closest to the end of its own draw distance, so small or far things before big or near ones. Copies of
 * a repeated prefab share its meshes and textures, so they stay or go together, by the nearest one. The
 * reach shrinks to match, and grows back once there is memory to spare.
 */
export class PropLoader implements PathResources {
  private readonly meshes = new Map<string, Promise<MeshData | null>>()
  private readonly materialData = new Map<string, Promise<MaterialData | null>>()
  private readonly textures = new Map<string, Promise<THREE.Texture | null>>()
  private readonly templates = new Map<string, Promise<TemplateData | null>>()
  /** Mesh bounding radius at unit scale, -1 for meshes that failed to load. */
  private readonly meshRadius = new Map<string, number>()
  private readonly meshRefs = new Map<string, number>()
  /** Meshes nothing holds, oldest first, with their size. */
  private readonly idleMeshes = new Map<string, number>()
  private idleBytes = 0
  private readonly materialRefs = new Map<string, number>()
  /** Materials nothing uses, and since when. */
  private readonly unusedMaterials = new Map<string, number>()
  private readonly textureRefs = new Map<string, number>()
  /** Size of each texture on the GPU, or about to be. */
  private readonly textureSizes = new Map<string, number>()
  private textureTotal = 0
  /** What each loaded texture was read at (px), and how large it turned out: smaller means there is no more of it. */
  private readonly textureLevels = new Map<string, { asked: number; size: number }>()
  /** How far away materials are, as of the last plan. Roads and grass hold theirs at any distance. */
  private materialDistance = new Map<string, number>()
  private readonly heldMaterials = new Map<string, number>()
  private resizing = 0
  private resizes: { id: string; key: string; linear: boolean; size: number; order: number }[] = []
  /** How far away the material being made is. */
  private makingAt = 0
  private reach = 1
  /** Where the camera was when memory last ran out. */
  private readonly trimCamera = new THREE.Vector3(Infinity, 0, 0)
  private growWait = GROW_WAIT
  private growAt = 0
  /** Even what is right at the camera doesn't fit: nothing more loads until the camera moves. */
  private full = false
  readonly materials: MaterialFactory
  private readonly usualBudget: number
  private cancelled = false
  progress: LoadProgress = { label: '', done: 0, total: 0, missing: 0 }

  private pending: Chunk[] = []
  private loaded: Chunk[] = []
  private queue: Chunk[] = []
  private cursor = 0
  /** Copies of what is loaded: they go in beside the queue, as they have nothing to wait for. */
  private copies: Chunk[] = []
  private copyCursor = 0
  /** While people wait: what has to be merged, beside the queue too. */
  private merges: Chunk[] = []
  private mergeCursor = 0
  private merging = 0
  private inFlight = 0
  /** How many of those are copies of what was loaded before. */
  private copying = 0
  private nextId = 1
  private settingsVersion = 0
  private planDirty = false
  /** A plan being worked out, a little every frame. */
  private planning: Generator<void, void> | null = null
  private planTime = -Infinity
  private readonly planCamera = new THREE.Vector3(Infinity, 0, 0)
  private readonly camera = new THREE.Vector3()
  /** Where the camera is about to be, which is where it is while it stands still. */
  private readonly ahead = new THREE.Vector3()
  private readonly speed = new THREE.Vector3()
  private readonly step = new THREE.Vector3()
  /** How far the camera has moved in all (m). */
  private travelled = 0
  private updated = 0
  private resized = -Infinity
  private reported = -Infinity
  private readonly sphere = new THREE.Sphere()
  private idleWaiters: (() => void)[] = []
  /** A level scene's colliders, already in world space. */
  private levelColliders: ColliderData[] = []
  private solids: Solid[] = []
  /** Placements of prefabs that weren't read yet. */
  private unread: Chunk[] = []
  /** Every placement of the map is known. */
  isListed = false
  /** Where less of the sky's light comes in, of all prefabs read so far. */
  readonly volumes = new EnvironmentVolumes()
  readonly lights = new LocalLights()
  stats = { loaded: 0, unloaded: 0, materials: 0, textures: 0, meshes: 0 }

  constructor(
    private readonly client: AssetClient,
    private readonly props: PropRenderer,
    private readonly field: TerrainField,
    private readonly caps: GpuCaps,
    shared: TerrainSharedUniforms,
    private textureSize: number,
    private memoryBudget: number,
    private readonly renderer: THREE.WebGLRenderer,
    private readonly budget: FrameBudget,
    private readonly warmup: ShaderWarmup,
    private readonly onProgress: (progress: LoadProgress) => void
  ) {
    this.usualBudget = memoryBudget
    this.materials = new MaterialFactory((key, linear) => this.texture(key, linear), shared, true, caps.maxTextures)
  }

  private get used() {
    return this.props.bytes + this.textureTotal + this.idleBytes
  }

  get memory(): MemoryUse {
    return { used: this.used, budget: this.memoryBudget, reach: this.reach }
  }

  private setTextureSize(cacheKey: string, bytes: number) {
    this.textureTotal += bytes - (this.textureSizes.get(cacheKey) ?? 0)
    if (bytes > 0) {
      this.textureSizes.set(cacheKey, bytes)
    } else {
      this.textureSizes.delete(cacheKey)
    }
  }

  /** Textures are counted per material that asked for them, and disposed when the last one is released. */
  texture(key: string, linear: boolean): Promise<THREE.Texture | null> {
    const cacheKey = `${key}|${linear ? 'l' : 's'}`
    this.textureRefs.set(cacheKey, (this.textureRefs.get(cacheKey) ?? 0) + 1)
    let pending = this.textures.get(cacheKey)
    if (!pending) {
      const asked = this.stage || !this.isSpare ? this.sizeAt(this.makingAt) : this.textureSize
      pending = this.readTexture(key, asked)
        .then((data) => {
          // Released again while it was being read: nobody is waiting for it.
          const texture = data && !this.cancelled && this.textureRefs.has(cacheKey) ? createTexture(data, this.caps, { linear }) : null
          if (!texture) {
            return null
          }
          this.setTextureSize(cacheKey, textureBytes(texture))
          if (this.used > this.memoryBudget && !this.full) {
            this.planDirty = true
          }
          // Uploaded within the frame budget, after any geometry waiting to go in, before it is used.
          return this.budget.schedule(WorkPriority.Texture, () => {
            if (!this.cancelled) {
              this.renderer.initTexture(texture)
              dropPixels(texture)
              if (this.textureRefs.has(cacheKey)) {
                this.textureLevels.set(cacheKey, { asked, size: Math.max(data!.width, data!.height) })
              }
            }
            return texture
          })
        })
        .catch(() => null)
      this.textures.set(cacheKey, pending)
    }
    return pending
  }

  /** What is loaded stays: its textures are read again one by one, nearest first. */
  changeTextureSize(size: number) {
    if (size !== this.textureSize) {
      this.textureSize = size
      this.resizes = []
      this.planDirty = true
    }
  }

  /** How large a texture has to be at a distance. */
  private sizeAt(distance: number) {
    if (this.stage) {
      const pixels = (this.stage.focal * TEXTURE_SPAN) / Math.max(1, distance)
      return Math.min(this.textureSize, Math.max(TEXTURE_LEAST, 2 ** Math.ceil(Math.log2(pixels))))
    }
    const part = distance < TEXTURE_NEAR ? 1 : distance < TEXTURE_MIDDLE ? 2 : 4
    return Math.max(Math.min(TEXTURE_LEAST, this.textureSize), this.textureSize / part)
  }

  /** There is so much memory left that textures are full size at any distance. */
  private get isSpare() {
    return this.keepsAll ? this.isAllSharp && this.used < this.memoryBudget * TIGHT : this.used < this.memoryBudget * SHARP_BELOW
  }

  /** Reads textures again at the size their distance asks for: nearest first while there is room, else those that are too large. */
  private resizeTextures() {
    this.resizes = []
    const isSpare = !this.stage && this.isSpare
    if (isSpare && ![...this.textureLevels.values()].some((x) => x.asked !== this.textureSize)) {
      return
    }
    const distances = new Map<string, { key: string; linear: boolean; distance: number }>()
    for (const material of this.materials.keys()) {
      const distance = this.heldMaterials.has(material) ? 0 : (this.materialDistance.get(material) ?? Infinity)
      for (const [key, linear] of this.materials.texturesOf(material)) {
        const id = `${key}|${linear ? 'l' : 's'}`
        const known = distances.get(id)
        if (!known || known.distance > distance) {
          distances.set(id, { key, linear, distance })
        }
      }
    }
    const isRoomy = this.used < this.memoryBudget * GROW_BELOW
    const jobs = this.resizes
    for (const [id, { key, linear, distance }] of distances) {
      const level = this.textureLevels.get(id)
      // What nothing in the scene uses is on its way in or out.
      if (!level || distance === Infinity) {
        continue
      }
      const size = isSpare ? this.textureSize : this.sizeAt(distance)
      if (size > level.asked && level.size >= level.asked && isRoomy) {
        jobs.push({ id, key, linear, size, order: distance })
      } else if (level.size > size && level.asked > size) {
        // A little farther than where it would grow, so it doesn't go back and forth.
        if (isSpare || level.size > this.sizeAt(distance * 0.8)) {
          jobs.push({ id, key, linear, size, order: 1e5 - distance })
        }
      } else if (level.asked > size && level.size <= size) {
        // There is no more of it than this anyway.
        level.asked = size
      }
    }
    jobs.sort((a, b) => b.order - a.order)
    this.pumpResizes()
  }

  /** Keeps a few going; the next plan lists them anew. */
  private pumpResizes() {
    while (this.resizing < (this.stage || this.isPatient ? STAGE_RESIZES : RESIZES) && this.resizes.length > 0 && !this.cancelled) {
      const job = this.resizes.pop()!
      if (job.size > (this.textureLevels.get(job.id)?.asked ?? Infinity) && this.used >= this.memoryBudget * GROW_BELOW) {
        continue
      }
      this.resizing++
      this.resizeTexture(job.id, job.key, job.linear, job.size)
        .catch(() => {})
        .finally(() => {
          this.resizing--
          this.planDirty = true
          this.pumpResizes()
        })
    }
  }

  private async resizeTexture(cacheKey: string, key: string, linear: boolean, size: number) {
    const before = this.textures.get(cacheKey)
    const level = this.textureLevels.get(cacheKey)
    if (!before || !level) {
      return
    }
    // Out of the list meanwhile, so it isn't picked twice.
    this.textureLevels.delete(cacheKey)
    const isCurrent = () => !this.cancelled && this.textures.get(cacheKey) === before
    const old = await before
    const data = await this.client.texture(key, size).catch(() => null)
    const texture = data && isCurrent() ? createTexture(data, this.caps, { linear }) : null
    if (!texture || !old) {
      if (isCurrent()) {
        this.textureLevels.set(cacheKey, { asked: size, size: level.size > size ? size : level.size })
      }
      return
    }
    await this.budget.schedule(WorkPriority.Texture, () => {
      if (!isCurrent()) {
        return
      }
      const bytes = textureBytes(texture)
      this.renderer.initTexture(texture)
      dropPixels(texture)
      this.textures.set(cacheKey, Promise.resolve(texture))
      this.setTextureSize(cacheKey, bytes)
      this.textureLevels.set(cacheKey, { asked: size, size: Math.max(data!.width, data!.height) })
      this.materials.replaceTexture(key, linear, texture)
      // A material made in this same frame may still be about to take the old one.
      setTimeout(() => {
        if (!this.cancelled) {
          this.materials.replaceTexture(key, linear, texture)
        }
        old.dispose()
      })
    })
  }

  /** At the size asked for, or else at whatever size can be read: without it, everything that shares it stays blank. */
  private async readTexture(key: string, asked: number) {
    for (const size of new Set([asked, 512, 256, 2048])) {
      const data = await this.read(() => this.client.texture(key, size)).catch(() => null)
      if (data || this.cancelled) {
        return data
      }
    }
    return null
  }

  /** Reads can fail for a moment, like while Steam or the game has hold of a file, so they get more than one chance. */
  private async read<T>(request: () => Promise<T>): Promise<T> {
    for (const wait of READ_WAITS) {
      try {
        return await request()
      } catch (ex) {
        if (this.cancelled) {
          throw ex
        }
        await new Promise((resolve) => setTimeout(resolve, wait))
      }
    }
    return request()
  }

  private releaseTexture(key: string, linear: boolean) {
    const cacheKey = `${key}|${linear ? 'l' : 's'}`
    const refs = (this.textureRefs.get(cacheKey) ?? 1) - 1
    if (refs > 0) {
      this.textureRefs.set(cacheKey, refs)
      return
    }
    this.textureRefs.delete(cacheKey)
    this.setTextureSize(cacheKey, 0)
    const pending = this.textures.get(cacheKey)
    this.textures.delete(cacheKey)
    this.textureLevels.delete(cacheKey)
    pending?.then((t) => t?.dispose())
  }

  private mesh(key: string) {
    let pending = this.meshes.get(key)
    if (!pending) {
      pending = this.read(() => this.client.mesh(key)).catch(() => null)
      this.meshes.set(key, pending)
    }
    return pending
  }

  private material(key: string) {
    let pending = this.materialData.get(key)
    if (!pending) {
      pending = this.read(() => this.client.material(key)).catch(() => null)
      this.materialData.set(key, pending)
    }
    return pending
  }

  /** Draws what moves by itself. Without it, all stands still. */
  motion: MotionLayer | null = null
  /** Where prefabs are that have particles, and whether they are all there is of them. */
  emitting: { seed: Chunk; path: string; placements: Placement[]; isBare: boolean }[] = []
  emittingVersion = 0

  /** Prefabs that couldn't be read, and how often that was tried. */
  private readonly failed = new Map<string, number>()

  private prefab(path: string) {
    let pending = this.templates.get(path)
    if (!pending) {
      pending = this.read(() => this.client.prefab(path))
        .then((x) => x && { ...x, items: [...x.items, ...(x.items.some((item) => item.lodCull === undefined) ? x.shadows.map(everCasting) : x.shadows)] })
        .catch(() => {
          // Not for good: whatever was in the way may be gone the next time.
          this.templates.delete(path)
          this.failed.set(path, (this.failed.get(path) ?? 0) + 1)
          return null
        })
      this.templates.set(path, pending)
    }
    return pending
  }

  /** Holds meshes (fetching what isn't cached) and learns their sizes. */
  private async acquireMeshes(keys: string[]) {
    for (const key of keys) {
      this.meshRefs.set(key, (this.meshRefs.get(key) ?? 0) + 1)
      const idle = this.idleMeshes.get(key)
      if (idle !== undefined) {
        this.idleMeshes.delete(key)
        this.idleBytes -= idle
      }
    }
    const list = await Promise.all(keys.map((k) => this.mesh(k)))
    const meshes = new Map<string, MeshData | null>()
    keys.forEach((key, i) => {
      const mesh = list[i]
      meshes.set(key, mesh)
      if (!this.meshRadius.has(key)) {
        this.meshRadius.set(key, mesh ? Math.max(0.05, Math.hypot(...mesh.boundsExtent)) : -1)
      }
    })
    return meshes
  }

  /** Meshes nothing holds move to the idle cache; the oldest drop out of it past its budget. */
  private releaseMeshes(keys: string[]) {
    for (const key of keys) {
      const refs = (this.meshRefs.get(key) ?? 1) - 1
      if (refs > 0) {
        this.meshRefs.set(key, refs)
        continue
      }
      this.meshRefs.delete(key)
      const pending = this.meshes.get(key)
      pending?.then((mesh) => {
        if (this.cancelled || this.meshRefs.has(key) || this.meshes.get(key) !== pending) {
          return
        }
        const previous = this.idleMeshes.get(key)
        if (previous !== undefined) {
          this.idleMeshes.delete(key)
          this.idleBytes -= previous
        }
        const bytes = mesh ? meshBytes(mesh) : 0
        this.idleMeshes.set(key, bytes)
        this.idleBytes += bytes
        this.dropIdleMeshes(this.reach < 1 ? 0 : IDLE_MESH_BYTES)
      })
    }
  }

  private dropIdleMeshes(limit: number) {
    for (const [oldest, size] of this.idleMeshes) {
      if (this.idleBytes <= limit) {
        break
      }
      this.idleMeshes.delete(oldest)
      this.idleBytes -= size
      this.meshes.delete(oldest)
    }
  }

  private async acquireMaterials(keys: string[], distance = 0) {
    for (const key of keys) {
      this.materialRefs.set(key, (this.materialRefs.get(key) ?? 0) + 1)
      this.unusedMaterials.delete(key)
    }
    const list = await Promise.all(keys.map((k) => this.material(k)))
    // Building a material (its generated shader code) is main-thread work: within the frame budget.
    return this.budget.schedule(WorkPriority.Geometry, () => {
      this.makingAt = distance
      return new Map<string, MaterialEntry | null>(keys.map((k, i) => [k, this.cancelled ? null : this.materials.get(k, list[i])]))
    })
  }

  private releaseMaterials(keys: string[]) {
    const now = performance.now()
    for (const key of keys) {
      const refs = (this.materialRefs.get(key) ?? 1) - 1
      if (refs > 0) {
        this.materialRefs.set(key, refs)
        continue
      }
      this.materialRefs.delete(key)
      this.unusedMaterials.set(key, now)
    }
  }

  /** Disposes materials (and textures only they used) that stayed unused through the grace period. */
  private disposeUnusedMaterials(grace = MATERIAL_GRACE, most = Infinity) {
    const now = performance.now()
    let disposed = false
    for (const [key, since] of this.unusedMaterials) {
      if (now - since < grace) {
        continue
      }
      if (most-- <= 0) {
        break
      }
      this.unusedMaterials.delete(key)
      for (const [texture, linear] of this.materials.release(key)) {
        this.releaseTexture(texture, linear)
      }
      disposed = true
    }
    if (disposed) {
      this.updateStats()
    }
  }

  /** For content outside the prop streamer (roads, rails, grass): the same mesh / material caches and counts. */
  holdMeshes(keys: string[]) {
    return this.acquireMeshes(keys)
  }

  dropMeshes(keys: string[]) {
    if (!this.cancelled) {
      this.releaseMeshes(keys)
    }
  }

  /** A material that was made from others and isn't in the files, like someone's skin. Call before holding it. */
  knowMaterial(key: string, data: MaterialData) {
    if (!this.materialData.has(key)) {
      this.materialData.set(key, Promise.resolve(data))
    }
  }

  async holdMaterials(keys: string[]) {
    for (const key of keys) {
      this.heldMaterials.set(key, (this.heldMaterials.get(key) ?? 0) + 1)
    }
    const materials = await this.acquireMaterials(keys)
    this.updateStats()
    return materials
  }

  dropMaterials(keys: string[]) {
    for (const key of keys) {
      const held = (this.heldMaterials.get(key) ?? 1) - 1
      if (held > 0) {
        this.heldMaterials.set(key, held)
      } else {
        this.heldMaterials.delete(key)
      }
    }
    if (!this.cancelled) {
      this.releaseMaterials(keys)
    }
  }

  /** Compiles the shaders these objects need in the background; draw them once it resolves. */
  prepare(objects: THREE.Object3D[]) {
    return this.warmup.prepare(objects)
  }

  private report(label: string) {
    const now = performance.now()
    if (label === this.progress.label && now - this.reported < REPORT_TIME) return
    this.reported = now
    this.progress.label = label
    this.onProgress({ ...this.progress })
  }

  /** A hand-built level scene: one template, already in world space, streamed per cell. */
  async loadLevel(name: string) {
    this.report(`Reading level scene "${name}"`)
    const template = await this.client.level(name)
    // The next plan replaces the label with the streaming progress, or clears it.
    this.planDirty = true
    if (!template || this.cancelled) {
      return !!template
    }
    this.levelColliders = template.colliders
    const group = this.createGroup(null)
    const seed = this.createChunk(group)
    seed.placements.push({ matrix: IDENTITY, biome: -1 })
    seed.maxScale = 1
    seed.min.set(0, 0, 0)
    seed.max.set(0, 0, 0)
    group.seeds.push(seed)
    await this.runExpand(group, { ...template, colliders: [] })
    return true
  }

  /**
   * Colliders of the prefabs read so far within `radius` of (x, z) (Unity space), each with the placement
   * matrix that takes it to world space.
   */
  collisionSources(x: number, z: number, radius: number) {
    const out: { matrix: ArrayLike<number>; colliders: ColliderData[] }[] = []
    if (this.levelColliders.length > 0) {
      out.push({ matrix: IDENTITY, colliders: this.levelColliders })
    }
    for (const solid of this.solids) {
      const reach = radius + solid.extent
      if (x < solid.min.x - reach || x > solid.max.x + reach || z < solid.min.z - reach || z > solid.max.z + reach) {
        continue
      }
      for (const placement of solid.placements) {
        const m = placement.matrix
        if (Math.hypot(m[12] - x, m[14] - z) <= reach) {
          out.push({ matrix: m, colliders: solid.template.colliders })
        }
      }
    }
    return out
  }

  /** Whether everything that may be solid around (x, z) was read, or won't be. */
  isSettledAt(x: number, z: number) {
    if (!this.isListed) {
      return false
    }
    this.unread = this.unread.filter((seed) => seed.state !== 'gone')
    return !this.unread.some((seed) => !seed.tooBig && this.isWithin(seed, x, z, SOLID_REACH))
  }

  private isWithin({ min, max }: Chunk, x: number, z: number, reach: number) {
    return x > min.x - reach && x < max.x + reach && z > min.z - reach && z < max.z + reach
  }

  /** Something is being read or put in, or about to be. */
  get isLoading() {
    return this.inFlight > 0 || (!!this.stage && (this.planDirty || !!this.planning || this.waiting > 0 || this.resizing > 0))
  }

  /** People wait for what loads, and nothing moves meanwhile. */
  get isPatient() {
    return this.isPeopleWaiting
  }

  set isPatient(isOn: boolean) {
    this.isPeopleWaiting = this.client.hurries = isOn
    this.planDirty = true
  }

  private isPeopleWaiting = false
  /** What is far away loads too, after what is near, until `finishAll`. */
  isTakingAll = false
  /** Not all of it fits. */
  private isAllFull = false
  /** It was loaded like that, so it stays while there is room. */
  private keepsAll = false
  /** Its textures all fit at full size. */
  private isAllSharp = false
  /** How many chunks were loaded before, how many prefabs aren't read yet, and how far it got. */
  private allFrom = 0
  private toRead = Infinity
  private allPart = 0
  /** What counts as wanted changed so often, and the last plan that is through knows of so many of them. */
  private wanted = 0
  private planned = 0
  /** How much was loaded once all that is far away was in. */
  private nearFrom = 0
  /** The prefab that came in last. */
  latest = ''

  private get takesFar() {
    return this.isTakingAll && !this.isAllFull
  }

  /** Loads all of the map, as far as it fits. */
  takeAll() {
    this.isTakingAll = this.keepsAll = true
    this.isAllFull = this.isAllSharp = false
    this.allFrom = this.stats.loaded
    this.toRead = Infinity
    this.allPart = this.nearFrom = 0
    this.wanted++
    this.planDirty = true
    this.planTime = -Infinity
  }

  /** From here on things load as the camera nears them again. What is there stays. */
  finishAll() {
    if (!this.isTakingAll) return
    this.isTakingAll = false
    this.wanted++
    let more = 0
    for (const [id, { asked, size }] of this.textureLevels) {
      if (asked < this.textureSize && size >= asked) more += (this.textureSizes.get(id) ?? 0) * ((this.textureSize / asked) ** 2 - 1)
    }
    this.isAllSharp = this.used + more < this.memoryBudget * ALL_FILL
    this.planDirty = true
    this.planTime = this.resized = -Infinity
  }

  /** What is there goes again once the camera is far from it, as without `takeAll`. */
  forgetAll() {
    this.isTakingAll = this.keepsAll = this.isAllSharp = false
    this.planDirty = true
  }

  /** How far `takeAll` is, 0 to 1. More turns up on the way, but it never goes back. */
  get partOfAll() {
    const kinds = this.byPath.size
    const read = this.isListed && kinds && this.toRead < Infinity ? 1 - Math.min(1, this.toRead / kinds) : 0
    const done = this.stats.loaded - this.allFrom
    const { left } = this
    if (this.takesFar) {
      const loaded = read * Math.max(done / (done + left + ALL_MORE), Math.min(1, this.used / (this.memoryBudget * ALL_FILL)))
      this.allPart = Math.max(this.allPart, read * ALL_READING + loaded * ALL_FAR)
    } else if (!this.isUnplanned) {
      this.nearFrom ||= this.stats.loaded
      const near = this.stats.loaded - this.nearFrom
      this.allPart = Math.max(this.allPart, ALL_READING + ALL_FAR + (1 - ALL_READING - ALL_FAR) * (this.isBusy ? near / (near + left + NEAR_MORE) : 1))
    }
    return this.allPart
  }

  /** What `left` says is from before. */
  get isUnplanned() {
    return !this.isListed || this.planned < this.wanted
  }

  /** There are prefabs of which nobody knows yet what they are made of. */
  get isReading() {
    return this.toRead > 0
  }

  /** Goes up with everything that comes in. */
  get gained() {
    return this.stats.loaded - (this.toRead < Infinity ? this.toRead : 0)
  }

  /** How many different prefabs there are, and of how many it is known what they are made of. */
  get kinds() {
    const total = this.byPath.size
    return { done: this.toRead < Infinity ? Math.max(0, total - this.toRead) : 0, total }
  }

  /** What came in since `takeAll`, and with what is still to come. */
  get pieces() {
    const done = this.stats.loaded - this.allFrom
    return { done, total: done + this.left }
  }

  /** What is far away is in, or as much of it as fits. */
  get hasFar() {
    return !this.takesFar
  }

  /** How much is on its way or about to be. */
  get left() {
    return this.waiting + this.inFlight
  }

  /** Something is on its way, textures included, or it isn't known yet whether there is more. */
  get isBusy() {
    return this.inFlight > 0 || this.waiting > 0 || this.planDirty || !!this.planning || this.resizing > 0 || this.resizes.length > 0
  }

  /** Chunks currently loaded: changes when content streams in or out. */
  get loadedCount() {
    return this.loaded.length
  }

  /** A collider mesh (not ref-counted: the collision world keeps its own cache). */
  collisionMesh(key: string) {
    return this.read(() => this.client.mesh(key)).catch(() => null)
  }

  /** What is solid of a prefab, wherever that is. */
  async collidersOf(path: string) {
    return (await this.prefab(path))?.colliders ?? null
  }

  /**
   * Placed prefabs (WorldData) or resources: indexed per prefab and cell, loaded as the camera nears them.
   * There can be hundreds of thousands, so they go in a few at a time.
   */
  async addPlacements(set: PrefabSet) {
    const groups = new Map<number, StreamGroup>()
    const seeds = new Map<string, Chunk>()
    const matrix = new THREE.Matrix4()
    const position = new THREE.Vector3()
    const rotation = new THREE.Quaternion()
    const scale = new THREE.Vector3()
    const add = (from: number, to: number) => {
      for (let i = from; i < to; i++) {
        const pathIndex = set.pathIndex[i]
        const path = set.paths[pathIndex]
        if (!path) {
          continue
        }
        position.fromArray(set.positions, i * 3)
        rotation.fromArray(set.rotations, i * 4)
        scale.fromArray(set.scales, i * 3)
        matrix.compose(position, rotation, scale)
        let group = groups.get(pathIndex)
        if (!group) {
          group = this.createGroup(path)
          groups.set(pathIndex, group)
          const before = this.byPath.get(path)
          if (before) this.twins.set(path, [...(this.twins.get(path) ?? []), before])
          this.byPath.set(path, group)
        }
        const home = cellKey(position.x, position.z)
        const key = `${pathIndex}|${home}`
        let seed = seeds.get(key)
        if (!seed) {
          seed = this.createChunk(group, home)
          seeds.set(key, seed)
          group.seeds.push(seed)
        }
        seed.placements.push({ matrix: matrix.toArray(new Float32Array(16)), biome: this.field.dominantBiome(position.x, position.z) })
        seed.min.min(position)
        seed.max.max(position)
        seed.maxScale = Math.max(seed.maxScale, Math.abs(scale.x), Math.abs(scale.y), Math.abs(scale.z))
      }
    }
    for (let i = 0; i < set.count && !this.cancelled; i += PLACE_STEP) {
      await this.budget.schedule(WorkPriority.Geometry, () => add(i, Math.min(set.count, i + PLACE_STEP)))
    }
    if (this.cancelled) {
      return
    }
    for (const seed of seeds.values()) {
      this.list(seed)
      this.unread.push(seed)
    }
    this.planDirty = true
  }

  // --- editing ---------------------------------------------------------------------------------

  private readonly byPath = new Map<string, StreamGroup>()
  /** What a server has there right now, apart from what the map has of the same prefabs. */
  private readonly live = new Map<string, StreamGroup>()
  /** Earlier groups of a prefab that came in several parts. */
  private readonly twins = new Map<string, StreamGroup[]>()

  /** The stream cell a place is in. */
  cellOf(x: number, z: number) {
    return cellKey(x, z)
  }

  /** How far a prefab reaches from its middle, once it was read. */
  extentOf(path: string) {
    const template = this.byPath.get(path)?.template
    return template ? templateExtent(template) : null
  }

  /** Resolves once the textures of what is loaded of a prefab are there. */
  async whenTextured(path: string) {
    const keys = () => (this.byPath.get(path)?.template?.items ?? []).flatMap((x) => x.materials.filter((key) => key !== null))
    const until = performance.now() + TEXTURED_TIME
    // It may still be its turn, among everything around the camera.
    while (!this.cancelled && this.isLoading && performance.now() < until && !keys().some((key) => this.materials.has(key))) {
      await new Promise((resolve) => setTimeout(resolve, 50))
    }
    await Promise.all(keys().map((key) => this.materials.whenLoaded(key)))
  }

  /** Whether a prefab turned out to have nothing to draw. */
  isEmpty(path: string) {
    return !!this.byPath.get(path)?.missing
  }

  /** The same, or it only has what can't be seen, like walls and volumes. */
  isUnseen(path: string, isLive = false) {
    const group = (isLive ? this.live : this.byPath).get(path)
    return !!group && (group.missing || (!!group.template && group.template.items.length + group.template.refs.length + group.template.lights.length === 0))
  }

  /** Whether something of a prefab is in the way of people, as far as is known. */
  isSolid(path: string, isLive = false) {
    return !!(isLive ? this.live : this.byPath).get(path)?.template?.colliders.length
  }

  /** The same, or it only has lights besides. */
  isBare(path: string) {
    const group = this.byPath.get(path)
    return !!group && (group.missing || (!!group.template && group.template.items.length + group.template.refs.length === 0))
  }

  /** Whether what a prefab draws is known, and that it draws something. */
  isSeen(path: string, isLive = false) {
    return !!(isLive ? this.live : this.byPath).get(path)?.template && !this.isUnseen(path, isLive)
  }

  /** How many prefabs have nothing to draw, as far as is known. */
  get missing() {
    let count = 0
    for (const group of this.byPath.values()) {
      count += group.missing ? 1 : 0
    }
    return count
  }

  /**
   * Replaces what a prefab has in some stream cells. What was there stays until the new content shows, and
   * the promise resolves then. With `isLive` it's about what a server has there right now, which the map's own stays out of.
   */
  async setPlacements(path: string, cells: Map<number, Placement[]>, isLive = false): Promise<void> {
    const known = isLive ? this.live : this.byPath
    let group = known.get(path)
    if (!group) {
      group = this.createGroup(path, isLive)
      known.set(path, group)
    }
    const twins = isLive ? [] : (this.twins.get(path) ?? [])
    const old: Chunk[] = []
    const added: Chunk[] = []
    const seeds: Chunk[] = []
    const position = new THREE.Vector3()
    for (const [home, placements] of cells) {
      for (const one of [group, ...twins]) {
        old.push(...(one.homes.get(home) ?? []))
        one.homes.delete(home)
      }
      if (placements.length === 0) {
        continue
      }
      const seed = this.createChunk(group, home)
      seed.placements = placements
      for (const { matrix: m } of placements) {
        position.set(m[12], m[13], m[14])
        seed.min.min(position)
        seed.max.max(position)
        seed.maxScale = Math.max(seed.maxScale, Math.hypot(m[0], m[1], m[2]), Math.hypot(m[4], m[5], m[6]), Math.hypot(m[8], m[9], m[10]))
      }
      seeds.push(seed)
    }
    const drop = (by: Chunk[] = []) => {
      const gone = new Set(old)
      // What was still being read may have turned into its parts since.
      for (const home of cells.keys()) {
        for (const one of [group, ...twins]) {
          const list = one.homes.get(home)
          for (const chunk of list ?? []) if (chunk.from && gone.has(chunk.from)) gone.add(chunk)
          if (list) one.homes.set(home, list.filter((x) => !gone.has(x)))
        }
      }
      const swapped = this.retire(gone, by)
      this.solids = this.solids.filter((x) => !gone.has(x.seed))
      this.lights.removeOf(gone)
      this.motion?.removeOf(gone)
      if (this.emitting.some((x) => gone.has(x.seed))) {
        this.emitting = this.emitting.filter((x) => !gone.has(x.seed))
        this.emittingVersion++
      }
      this.volumes.removeOf(gone)
      return swapped
    }
    if (group.missing || seeds.length === 0) {
      drop()
      return
    }
    group.seeds.push(...seeds)
    if (group.template) {
      // Not while the rest of it is being worked through: that picks up the new ones as well.
      if (!group.busy) {
        group.busy = true
        await this.runExpand(group, group.template).finally(() => (group.busy = false))
      }
    } else {
      seeds.forEach((x) => this.list(x))
      this.unread.push(...seeds)
    }
    this.planDirty = true
    this.planTime = -Infinity
    for (const { home } of seeds) {
      added.push(...(group.homes.get(home) ?? []))
    }
    const until = performance.now() + REPLACE_TIME
    const isWaiting = (chunk: Chunk) => !chunk.isDropped && chunk.state !== 'gone' && !chunk.ready && this.isNear(chunk, this.camera)
    const current = () => (group.template ? seeds.flatMap((x) => group.homes.get(x.home) ?? []) : added)
    while (!this.cancelled && performance.now() < until && current().some(isWaiting)) {
      await new Promise((resolve) => setTimeout(resolve, 30))
    }
    if (!this.cancelled) {
      const before = new Set(old)
      const by = current().filter((x) => x.ready && !before.has(x) && !(x.from && before.has(x.from)))
      await Promise.race([drop(by), new Promise((resolve) => setTimeout(resolve, SWAP_TIME))])
    }
  }

  /** Those that `by` takes the place of are drawn until that is. */
  private retire(gone: Set<Chunk>, by: Chunk[] = []) {
    for (const chunk of gone) chunk.isDropped = true
    // All in one go: taking anything out looks through everything there is.
    const swapped = this.unload(new Set([...gone].filter((x) => x.state === 'loaded' && x.ready)), by)
    for (const chunk of gone) if (chunk.state === 'pending') chunk.state = 'gone'
    this.planDirty = true
    return swapped
  }

  private createGroup(path: string | null, isLive = false): StreamGroup {
    return { path, isLive, template: null, instanced: false, version: 0, missing: false, busy: false, seeds: [], seen: [], known: 0, buried: 0, nearest: new Array(TIERS).fill(Infinity), homes: new Map(), isSettled: false }
  }

  private createChunk(group: StreamGroup, home = 0): Chunk {
    const chunk: Chunk = {
      id: this.nextId++,
      group,
      template: null,
      tier: TIERS - 1,
      lod: createLodState(),
      placements: [],
      min: new THREE.Vector3(Infinity, Infinity, Infinity),
      max: new THREE.Vector3(-Infinity, -Infinity, -Infinity),
      extent: 0,
      maxScale: 0,
      state: 'pending',
      ready: false,
      bytes: 0,
      tooBig: false,
      isBuried: null,
      listed: false,
      meshKeys: [],
      materialKeys: [],
      range: 0,
      rangeVersion: -1,
      rangeSettings: -1,
      sleepsUntil: 0,
      home,
      from: null,
      isDropped: false,
    }
    const list = group.homes.get(home)
    if (list) {
      list.push(chunk)
    } else {
      group.homes.set(home, [chunk])
    }
    return chunk
  }

  /** The template is known: its placements turn into chunks, one per tier and, for merged ones, per cell their parts are in. */
  private async runExpand(group: StreamGroup, template: TemplateData) {
    const steps = this.expand(group, template)
    let isDone = false
    while (!isDone && !this.cancelled) {
      await this.budget.schedule(WorkPriority.Geometry, () => {
        const until = performance.now() + EXPAND_TIME
        while (!isDone && performance.now() < until) {
          isDone = !!steps.next().done
        }
      })
    }
  }

  /** Turns a group's seeds into chunks. Big prefabs take a while, so it stops now and then. */
  private *expand(group: StreamGroup, template: TemplateData): Generator<void> {
    indexLods(template)
    yield
    group.template = template
    group.version++
    this.planDirty = true
    const extent = templateExtent(template)
    const count = group.seeds.reduce((sum, seed) => sum + seed.placements.length, 0)
    if (!group.isSettled) {
      group.isSettled = true
      group.instanced = group.isLive ? template.items.length <= MOST_LIVE_ITEMS : count >= (template.items.length > BIG_PREFAB ? BIG_THRESHOLD : INSTANCE_THRESHOLD)
    }
    const sub = (items: RenderItem[]): TemplateData => ({ name: template.name, items, shadows: [], refs: [], colliders: [], volumes: [], lights: [] })
    // What moves is drawn elsewhere.
    const { motion } = this
    const still = motion && template.movers ? template.items.filter((x) => x.mover === undefined) : template.items
    const lights = motion ? template.lights.filter((x) => x.mover === undefined) : template.lights
    let home = 0
    let from: Chunk | null = null
    const add = (tier: number, items: TemplateData, placements: Placement[], maxScale: number, lod: LodState) => {
      const chunk = this.createChunk(group, home)
      chunk.tier = tier
      chunk.template = items
      chunk.placements = placements
      chunk.maxScale = maxScale
      chunk.lod = lod
      chunk.from = from
      if (from?.isDropped) {
        chunk.isDropped = true
        chunk.state = 'gone'
      } else {
        this.list(chunk)
      }
      return chunk
    }
    const tiers = Array.from({ length: TIERS }, (_, tier) => sub(still.filter((item) => lodBand(item)?.tier === tier)))
    const hasStandIn = tiers[TIER_STANDIN].items.length > 0
    const at = new THREE.Vector3()
    const matrix = new THREE.Matrix4()
    // More may be added while this goes on.
    for (const seed of group.seeds) {
      seed.state = 'gone'
      home = seed.home
      from = seed
      if (seed.isDropped) {
        continue
      }
      for (const placement of template.volumes.length + lights.length > 0 ? seed.placements : []) {
        for (const light of lights) {
          this.lights.add(light, placement.matrix, seed)
        }
        for (const volume of template.volumes) {
          const placed = placeVolume(volume, placement.matrix)
          if (placed) {
            this.volumes.add(placed, seed)
          }
        }
      }
      if (template.movers) motion?.add(template, seed.placements, seed)
      if (template.emitters && group.path !== null) {
        this.emitting.push({ seed, path: group.path, placements: seed.placements, isBare: template.items.length + template.refs.length === 0 })
        this.emittingVersion++
      }
      if (template.colliders.length > 0) {
        this.solids.push({ seed, template, placements: seed.placements, min: seed.min, max: seed.max, extent: extent * Math.max(1, seed.maxScale) })
      }
      if (group.instanced) {
        const lod = createLodState(hasStandIn ? { parts: 1, ready: 0 } : null)
        tiers.forEach((items, tier) => {
          if (items.items.length > 0) {
            const chunk = add(tier, items, seed.placements, seed.maxScale, lod)
            chunk.min.copy(seed.min)
            chunk.max.copy(seed.max)
            chunk.extent = extent * seed.maxScale
          }
        })
        continue
      }
      for (const placement of seed.placements) {
        matrix.fromArray(placement.matrix as number[])
        const whole = hasStandIn ? { parts: 0, ready: 0 } : null
        const cells = new Map<number, { lod: LodState; items: RenderItem[][]; statics: Map<number, [number, number]>; min: THREE.Vector3; max: THREE.Vector3 }>()
        let count = 0
        for (const item of still) {
          if (++count % 256 === 0) {
            yield
          }
          const band = lodBand(item)
          if (!band) {
            continue
          }
          at.fromArray(item.lodCenter).applyMatrix4(matrix)
          const key = isStandIn(item) ? -1 : cellKey(at.x, at.z)
          let cell = cells.get(key)
          if (!cell) {
            cell = { lod: createLodState(whole), items: [[], [], [], []], statics: new Map(), min: at.clone(), max: at.clone() }
            cells.set(key, cell)
            if (whole && key >= 0) {
              whole.parts++
            }
          }
          cell.items[band.tier].push(item)
          cell.min.min(at)
          cell.max.max(at)
          const staticKey = staticCellKey(at.x, at.z)
          const heights = cell.statics.get(staticKey)
          if (!heights) {
            cell.statics.set(staticKey, [at.y, at.y])
          } else {
            heights[0] = Math.min(heights[0], at.y)
            heights[1] = Math.max(heights[1], at.y)
          }
        }
        for (const cell of cells.values()) {
          cell.items.forEach((items, tier) => {
            if (items.length > 0) {
              const chunk = add(tier, sub(items), [placement], seed.maxScale, cell.lod)
              chunk.cells = cell.statics
              const cx = Math.floor(cell.min.x / STREAM_CELL) * STREAM_CELL
              const cz = Math.floor(cell.min.z / STREAM_CELL) * STREAM_CELL
              chunk.area = [cx, cell.min.y, cz, cx + STREAM_CELL, cell.max.y, cz + STREAM_CELL]
              chunk.min.copy(cell.min)
              chunk.max.copy(cell.max)
              chunk.extent = STATIC_CELL
            }
          })
        }
      }
    }
    group.seeds = []
  }

  private list(chunk: Chunk) {
    if (!chunk.listed) {
      chunk.listed = true
      this.pending.push(chunk)
    }
  }

  /** Draw distances changed (object detail / view distance): what is in range has to be worked out again. */
  invalidateRanges() {
    this.settingsVersion++
    this.planDirty = true
    this.reach = 1
    this.full = false
    this.trimCamera.x = Infinity
  }

  /** Resolves once nothing in range is left to load. */
  idle() {
    return new Promise<void>((resolve) => {
      if (this.cancelled) {
        resolve()
      } else {
        this.idleWaiters.push(resolve)
        this.planDirty = true
      }
    })
  }

  /** The farthest the chunk's content can be drawn from, as far as is known so far. */
  private chunkRange(chunk: Chunk) {
    const group = chunk.group
    if (chunk.rangeVersion === group.version && chunk.rangeSettings === this.settingsVersion) {
      return chunk.range
    }
    let range = this.props.maxDistance
    if (chunk.template) {
      range = 0
      for (const item of chunk.template.items) {
        const radius = this.meshRadius.get(item.mesh)
        if (radius === undefined) {
          // Size unknown until the mesh is read: where its detail level ends is the most it can be.
          range = Math.max(range, this.props.drawDistance(item, Infinity))
        } else if (radius >= 0) {
          range = Math.max(range, this.props.drawDistance(item, radius * itemScale(item) * chunk.maxScale))
        }
      }
      range = range > 0 ? range + chunk.extent : 0
      if (range > BURIED_RANGE && this.isBuried(chunk)) {
        range = BURIED_RANGE
      }
    }
    chunk.range = range
    chunk.rangeVersion = group.version
    chunk.rangeSettings = this.settingsVersion
    return range
  }

  /** Whether a chunk is under the ground, as far as can be told before it is loaded. */
  private isBuried(chunk: Chunk) {
    if (chunk.isBuried !== null) {
      return chunk.isBuried
    }
    const { group, min, max } = chunk
    // More of what is under the ground everywhere else (train tunnels). Always looked at again close by.
    const isUsual = group.known >= 2 && group.buried === group.known
    const depth = isUsual ? 0 : BURIED_DEPTH
    if (!isUsual && group.instanced) {
      return false
    }
    const x = (min.x + max.x) / 2
    const z = (min.z + max.z) / 2
    return [this.field.heightAt(x, z), this.field.heightAt(min.x, min.z), this.field.heightAt(max.x, max.z), this.field.heightAt(min.x, max.z), this.field.heightAt(max.x, min.z)].every((ground) => ground > max.y + depth)
  }

  private stage: Stage | null = null
  private readonly everSeen = new Map<Chunk, boolean>()

  private isEverSeen(chunk: Chunk) {
    let isSeen = this.everSeen.get(chunk)
    if (isSeen === undefined) {
      isSeen = !this.isOverhead(chunk) && this.stage!.sees(chunk.min, chunk.max, chunk.extent)
      this.everSeen.set(chunk, isSeen)
    }
    return isSeen
  }

  /** The camera stays deep under this height (m), where nothing of the surface shows. */
  private ceiling = Infinity

  /** Leaves out the surface until the next stage. */
  setCeiling(height: number) {
    this.ceiling = height
    this.isStageNew = true
    this.everSeen.clear()
    this.invalidateRanges()
    this.planTime = -Infinity
  }

  private isOverhead(chunk: Chunk) {
    const { ceiling, field } = this
    if (ceiling === Infinity) return false
    const { min, max } = chunk
    // Merged ones have the heights of their parts, the others those of where they stand.
    const lowest = chunk.cells ? min.y : min.y + chunk.maxScale * chunk.template!.items.reduce((least, x) => Math.min(least, x.lodCenter[1]), 0)
    if (this.stage!.boxDistance(min.x, min.y, min.z, max.x, max.y, max.z) < CEILING_NEAR) return lowest > ceiling + CEILING_ROOM
    // Elsewhere the land can be much lower than above the camera.
    return lowest > ceiling || [[(min.x + max.x) / 2, (min.z + max.z) / 2], [min.x, min.z], [max.x, max.z], [min.x, max.z], [max.x, min.z]].every(([x, z]) => lowest > field.heightAt(x, z) - SUNK)
  }

  /** Even with everything out that matters less, there is too little memory for all of it. */
  get isShort() {
    if (this.isStageNew) return false
    if (this.reach < 1 || this.full) return true
    // How much all of it takes shows long before the memory is full, and what barely fits still does.
    const { used, memoryBudget: budget } = this
    const most = !this.stage || this.waiting === 0 || used < budget * STAGE_GUESS ? Infinity : used < budget * STAGE_FULL ? STAGE_OVER : STAGE_MOST
    return this.guess > budget * most
  }

  /** How much everything takes that is or will be there, going by what is. */
  private get guess() {
    const { length: loaded } = this.loaded
    return (this.used * (loaded + this.waiting + this.inFlight)) / Math.max(1, loaded)
  }

  /** How many things came in so far, and how many are still to come. Null until it is known what a new scene needs. */
  get progressOfStage() {
    return this.isStageNew ? null : { done: this.stats.loaded, left: this.waiting + this.inFlight }
  }

  /** What isn't of use for it is still there. */
  private isStageNew = false

  /**
   * What loads goes by a whole move of the camera until this is null again, and textures are full size at any distance.
   * `memory` is how much of the usual memory it may take, and above 1 all that can be spared.
   */
  setStage(stage: Stage | null, memory = 1) {
    this.stage = stage
    if (stage) this.forgetAll()
    this.ceiling = Infinity
    this.isStageNew = !!stage
    this.everSeen.clear()
    this.memoryBudget = !stage ? this.usualBudget : memory > 1 ? Math.max(this.usualBudget, stageMemory()) : this.usualBudget * memory
    // Nothing keeps sleeping.
    this.invalidateRanges()
    this.planTime = this.resized = -Infinity
  }

  private distanceTo(chunk: Chunk, camera: THREE.Vector3) {
    if (this.stage) return this.stage.boxDistance(chunk.min.x, chunk.min.y, chunk.min.z, chunk.max.x, chunk.max.y, chunk.max.z)
    const dx = Math.max(chunk.min.x - camera.x, 0, camera.x - chunk.max.x)
    const dy = Math.max(chunk.min.y - camera.y, 0, camera.y - chunk.max.y)
    const dz = Math.max(chunk.min.z - camera.z, 0, camera.z - chunk.max.z)
    return Math.sqrt(dx * dx + dy * dy + dz * dz)
  }

  /** How far away its textures are. Those of pictures and videos count as nearer when they are on something large, as one may cover all of it. */
  private textureDistance(chunk: Chunk, camera: THREE.Vector3) {
    const distance = this.distanceTo(chunk, camera)
    if (!this.stage || !chunk.template) return distance
    let radius = 0
    for (const item of chunk.template.items) radius = Math.max(radius, (this.meshRadius.get(item.mesh) ?? 0) * itemScale(item))
    return Math.max(0, distance - chunk.extent) * Math.min(1, TEXTURE_SPAN / (2 * radius * chunk.maxScale || 1))
  }

  /** How far out the chunk is within the range it loads in: 0 at the camera, 1 where it starts to load. */
  private farness(chunk: Chunk, camera: THREE.Vector3) {
    if (this.stage && chunk.template && !this.isEverSeen(chunk)) return Infinity
    const distance = this.distanceTo(chunk, camera) - LOAD_PAD
    const range = this.chunkRange(chunk)
    return range <= 0 ? Infinity : distance <= 0 ? 0 : distance / (range * LOAD_MARGIN)
  }

  /** What the reach is held against: one more copy of a prefab that is loaded anyway costs next to nothing. */
  private cost(chunk: Chunk, camera: THREE.Vector3) {
    if (chunk.group.instanced) {
      return chunk.group.nearest[chunk.tier]
    }
    // The coarse level of a monument nearby is light, and the first thing anyone misses: it goes last.
    const isMissed = chunk.tier >= COARSE_TIER && this.distanceTo(chunk, camera) < COARSE_KEPT
    return this.farness(chunk, camera) * (isMissed ? COARSE_WEIGHT : 1)
  }

  private inRange(chunk: Chunk, camera: THREE.Vector3) {
    if (this.takesFar && !chunk.isDropped) return this.chunkRange(chunk) > 0
    return this.isNear(chunk, camera)
  }

  private isNear(chunk: Chunk, camera: THREE.Vector3) {
    if (chunk.isDropped) return false
    if (!chunk.template && this.isWithin(chunk, camera.x, camera.z, SOLID_REACH)) {
      return true
    }
    if (this.farness(chunk, camera) > 1 && this.farness(chunk, this.ahead) > 1) return false
    return this.reach >= 1 || this.cost(chunk, camera) <= this.reach
  }

  /** Goes by how the camera moved lately. A jump isn't a speed. */
  private lookAhead(camera: THREE.Vector3, now: number) {
    const seconds = Math.min(0.1, (now - this.updated) / 1000)
    this.updated = now
    const step = this.step.subVectors(camera, this.camera)
    const moved = step.length()
    this.travelled += moved
    if (seconds > 0) {
      if (moved > AHEAD_MOST) this.speed.setScalar(0)
      else this.speed.lerp(step.divideScalar(seconds), 1 - Math.exp(-seconds * AHEAD_EASE))
    }
    this.ahead.copy(this.speed).multiplyScalar(AHEAD_TIME).clampLength(0, AHEAD_MOST).add(camera)
  }

  /** Call every frame with the camera (Unity space) and its view frustum (Unity space). */
  update(camera: THREE.Vector3, frustum: THREE.Frustum) {
    if (this.cancelled) {
      return
    }
    const now = performance.now()
    this.lookAhead(camera, now)
    this.camera.copy(camera)
    if (this.planning) {
      this.stepPlan(now)
      return
    }
    const since = now - this.planTime
    const moved = this.planCamera.distanceToSquared(camera) > 16
    const unused = this.unusedMaterials.size > 0 && since > PLAN_ACTIVE
    if ((this.planDirty && since > PLAN_DIRTY) || (moved && since > PLAN_MOVED) || ((this.inFlight > 0 || this.canGrow(now)) && since > PLAN_ACTIVE) || unused) {
      this.planning = this.plan(camera.clone(), frustum.clone(), now)
      this.stepPlan(now)
    }
  }

  private stepPlan(start: number) {
    const most = this.stage || this.isPatient ? PLAN_TIME_STAGE : this.speed.lengthSq() > 1 ? PLAN_TIME_MOVING : PLAN_TIME
    while (!this.planning!.next().done) {
      if (performance.now() - start > most) {
        return
      }
    }
    this.planning = null
  }

  /**
   * Unloads what the camera left far behind, then orders everything in range: on screen first,
   * nearest first. There can be tens of thousands of chunks, so it takes a few frames.
   */
  private *plan(camera: THREE.Vector3, frustum: THREE.Frustum, now: number): Generator<void, void> {
    this.planDirty = false
    this.planTime = now
    const { wanted } = this
    this.planCamera.copy(camera)
    // As far as it got when it was at `camera`: it may jump while this goes on.
    const { travelled } = this

    // Compact the pending list first, so chunks unloaded below are listed again exactly once.
    let write = 0
    for (const chunk of this.pending) {
      if (chunk.state === 'pending' || chunk.state === 'loading') {
        this.pending[write++] = chunk
      } else {
        chunk.listed = false
      }
    }
    this.pending.length = write
    const nearest = new Map<StreamGroup, number[]>()
    let n = 0
    // Only what is short of memory goes by it.
    const isTight = this.reach < 1 || this.used > this.memoryBudget * TIGHT
    for (const list of isTight ? [this.pending.slice(), this.loaded.slice()] : []) {
      for (const chunk of list) {
        let near = nearest.get(chunk.group)
        if (!near) {
          near = new Array(TIERS).fill(Infinity) as number[]
          nearest.set(chunk.group, near)
        }
        near[chunk.tier] = Math.min(near[chunk.tier], this.farness(chunk, camera))
        if (++n % PLAN_BATCH === 0) yield
      }
    }
    for (const [group, near] of nearest) {
      group.nearest = near
    }
    if (!this.isTakingAll && this.used > this.memoryBudget * (this.stage ? STAGE_KEEP_BELOW : this.keepsAll ? ALL_KEEP : KEEP_BELOW)) yield* this.keepsAll ? this.unloadFarthest(camera) : this.unloadFar(camera)
    yield
    if (this.isStageNew) {
      this.isStageNew = false
      this.disposeUnusedMaterials(0)
      this.dropIdleMeshes(0)
    }
    this.disposeUnusedMaterials(MATERIAL_GRACE, DISPOSE_MOST)
    if (now - this.resized > RESIZE_TIME) {
      this.resized = now
      const distances = new Map<string, number>()
      for (const chunk of this.loaded.slice()) {
        const distance = this.textureDistance(chunk, camera)
        for (const key of chunk.materialKeys) {
          if (distance < (distances.get(key) ?? Infinity)) {
            distances.set(key, distance)
          }
        }
        if (++n % PLAN_BATCH === 0) yield
      }
      this.materialDistance = distances
      yield
      this.resizeTextures()
      yield
    }
    this.trim(camera, now)

    // In steps of PLAN_STEP metres rather than sorted: there can be tens of thousands.
    const candidates: Chunk[][] = []
    // More may come in at the end while this goes on, but none leave.
    const { pending } = this
    for (let i = 0, count = pending.length; i < count; i++) {
      const chunk = pending[i]
      if (!this.takesFar && chunk.sleepsUntil > travelled && chunk.rangeVersion === chunk.group.version && chunk.rangeSettings === this.settingsVersion) {
        if (++n % (PLAN_BATCH * 8) === 0) yield
        continue
      }
      if (++n % PLAN_BATCH === 0) yield
      // Reading what a prefab is made of takes no memory to speak of, and its volumes, lamps and walls count without its models.
      if (chunk.state !== 'pending' || (this.full && chunk.template)) {
        continue
      }
      if (chunk.tooBig || !this.inRange(chunk, camera)) {
        const range = this.chunkRange(chunk)
        const away = this.distanceTo(chunk, camera) - LOAD_PAD - range * LOAD_MARGIN - AHEAD_MOST
        if (away > 0) chunk.sleepsUntil = range > 0 ? travelled + away : Infinity
        continue
      }
      const d = Math.min(this.distanceTo(chunk, camera), this.distanceTo(chunk, this.ahead))
      this.sphere.center.addVectors(chunk.min, chunk.max).multiplyScalar(0.5)
      this.sphere.radius = chunk.min.distanceTo(chunk.max) * 0.5 + chunk.extent + 20
      const onScreen = frustum.intersectsSphere(this.sphere)
      const isFar = this.takesFar && !this.isNear(chunk, camera)
      // How much there is only shows once all prefabs are read.
      const priority = isFar ? (chunk.template ? ALL_PAD * (TIERS - chunk.tier) + d : 0) : (onScreen ? d : d * OFFSCREEN_WEIGHT + OFFSCREEN_PAD) + (chunk.template ? TIER_PAD[chunk.tier] : 0)
      ;(candidates[Math.floor(priority / PLAN_STEP)] ??= []).push(chunk)
    }
    // How far a prefab can be seen from is unknown until one of it was read, and most of the map turns
    // out to be out of range then. So only the first of each such prefab goes in.
    const unread = new Set<StreamGroup>()
    yield
    if (this.cancelled) {
      return
    }
    this.queue = []
    this.copies = []
    this.copyCursor = 0
    this.merges = []
    this.mergeCursor = 0
    for (const step of candidates) {
      for (const chunk of step ?? []) {
        if (!chunk.template) {
          if (chunk.group.busy || unread.has(chunk.group)) {
            continue
          }
          unread.add(chunk.group)
        }
        const isMerge = this.isPatient && !!chunk.template && !chunk.group.instanced
        ;(isMerge ? this.merges : chunk.group.instanced && chunk.group.seen[chunk.tier] ? this.copies : this.queue).push(chunk)
      }
    }
    this.cursor = 0
    this.toRead = unread.size
    this.planned = wanted
    this.pump()
    if (this.inFlight === 0 && this.waiting === 0) {
      this.settle()
      this.grow(now)
    } else {
      this.progress.total = this.progress.done + this.inFlight + this.waiting
      this.report(STREAM_LABEL)
    }
  }

  /** Takes out loaded chunks the camera is well past, and lets go of what they held. */
  private *unloadFar(camera: THREE.Vector3): Generator<void, void> {
    const gone = new Set<Chunk>()
    let n = 0
    for (const chunk of this.loaded.slice()) {
      if (chunk.ready && chunk.state === 'loaded' && (this.stage ? this.farness(chunk, camera) > 1 : this.distanceTo(chunk, camera) > this.chunkRange(chunk) * UNLOAD_MARGIN + UNLOAD_PAD)) {
        gone.add(chunk)
        if (gone.size >= UNLOAD_MOST && !this.stage) break
      }
      if (++n % PLAN_BATCH === 0) yield
    }
    // Some may have gone another way since.
    for (const chunk of gone) if (chunk.state !== 'loaded') gone.delete(chunk)
    this.unload(gone)
  }

  /** The same where all of the map was loaded: only what is farthest beyond where it shows. */
  private *unloadFarthest(camera: THREE.Vector3): Generator<void, void> {
    const far: { chunk: Chunk; farness: number }[] = []
    let n = 0
    for (const chunk of this.loaded.slice()) {
      const farness = this.farness(chunk, camera)
      if (farness > UNLOAD_MARGIN) far.push({ chunk, farness })
      if (++n % PLAN_BATCH === 0) yield
    }
    far.sort((a, b) => b.farness - a.farness)
    this.unload(new Set(far.filter(({ chunk }) => chunk.ready && chunk.state === 'loaded').slice(0, UNLOAD_MOST).map(({ chunk }) => chunk)))
  }

  /** Over the memory budget: takes out what matters least, and stops loading anything like it. */
  private trim(camera: THREE.Vector3, now: number) {
    this.full = false
    if (this.used < this.memoryBudget) {
      return
    }
    this.dropIdleMeshes(0)
    this.disposeUnusedMaterials(0)
    this.growWait = camera.distanceTo(this.trimCamera) < SAME_PLACE ? Math.min(GROW_WAIT_MAX, this.growWait * 2) : GROW_WAIT
    this.growAt = now + this.growWait
    this.trimCamera.copy(camera)
    const target = this.memoryBudget * TRIM_TO
    const huge = this.loaded.filter((chunk) => chunk.ready && chunk.bytes > this.memoryBudget * TOO_BIG)
    for (const chunk of huge) {
      chunk.tooBig = true
    }
    this.unload(new Set(huge))
    this.disposeUnusedMaterials(0)
    const order = this.loaded
      .filter((chunk) => chunk.ready)
      .map((chunk) => ({ chunk, cost: this.cost(chunk, camera) }))
      .filter((entry) => entry.cost > 0)
      .sort((a, b) => b.cost - a.cost)
    // Meshes and textures are shared, so what a chunk frees only shows once it is out.
    let i = 0
    while (i < order.length && this.used > target) {
      const { cost } = order[i]
      const gone = new Set<Chunk>()
      // A few at a time, and all copies of a prefab at once.
      while (i < order.length && order[i].cost >= cost * TRIM_STEP) {
        gone.add(order[i++].chunk)
      }
      this.unload(gone)
      this.disposeUnusedMaterials(0)
      // Just short of what was taken out, so it doesn't come straight back.
      this.reach = Math.min(this.reach, cost * TRIM_STEP * 0.999)
    }
    this.full = this.used >= this.memoryBudget
  }

  private canGrow(now: number) {
    return this.reach < 1 && this.inFlight === 0 && now >= this.growAt && this.used < this.memoryBudget * GROW_BELOW
  }

  /** Memory to spare again: lets content load from a little farther away, a step per plan. */
  private grow(now: number) {
    if (this.canGrow(now)) {
      this.reach = Math.min(1, Math.max(this.reach * 1.15, this.reach + 0.02))
      this.planDirty = true
    }
  }

  private unload(gone: Set<Chunk>, by: Chunk[] = []): Promise<void> | undefined {
    let write = 0
    for (const chunk of this.loaded) {
      if (chunk.state === 'loaded' && !gone.has(chunk)) {
        this.loaded[write++] = chunk
      }
    }
    this.loaded.length = write
    if (gone.size === 0) {
      return
    }
    const ids = new Set([...gone].map((chunk) => chunk.id))
    const swapped = by.length ? this.props.replaceOwners(ids, by.map((chunk) => chunk.id)) : undefined
    if (!swapped) this.props.removeOwners(ids)
    for (const chunk of gone) {
      this.releaseMaterials(chunk.materialKeys)
      this.releaseMeshes(chunk.meshKeys)
      chunk.materialKeys = []
      chunk.meshKeys = []
      chunk.state = 'pending'
      chunk.ready = false
      this.list(chunk)
    }
    this.stats.unloaded += gone.size
    this.updateStats()
    return swapped
  }

  /** Nothing in range left: wake whoever waits for that, and start the next round's count from zero. */
  private settle() {
    if (this.progress.label) {
      this.progress.done = 0
      this.progress.total = 0
      this.report('')
    }
    const waiters = this.idleWaiters
    this.idleWaiters = []
    for (const resolve of waiters) {
      resolve()
    }
  }

  private get waiting() {
    return this.queue.length - this.cursor + this.copies.length - this.copyCursor + this.merges.length - this.mergeCursor
  }

  private get concurrency() {
    const room = this.memoryBudget * (this.stage || this.isPatient ? PATIENT_FILL : TIGHT) - this.used
    return room < 0 ? CONCURRENCY_TIGHT : Math.min(CONCURRENCY_MOST, Math.max(CONCURRENCY, Math.floor(room / ROOM_FOR_ONE)))
  }

  private pump() {
    if (this.cancelled || this.waiting === 0) {
      return
    }
    if (this.used >= this.memoryBudget) {
      // The next plan makes room, or finds that there is none to make.
      this.planDirty ||= !this.full
      this.queue = this.queue.slice(this.cursor).filter((chunk) => !chunk.template)
      this.cursor = 0
      this.copies = []
      this.merges = []
      this.copyCursor = this.mergeCursor = 0
    }
    if (this.takesFar && this.used >= this.memoryBudget * ALL_FILL) {
      // The next plan goes on with what is near.
      this.isAllFull = this.planDirty = true
      this.wanted++
      this.queue = []
      this.copies = []
      this.merges = []
      this.cursor = this.copyCursor = this.mergeCursor = 0
    }
    const isTight = !this.stage && !this.isPatient && this.used > this.memoryBudget * TIGHT
    while (this.copying < (isTight ? CONCURRENCY : this.stage || this.isPatient ? STAGE_COPIES : COPIES) && this.copyCursor < this.copies.length) {
      const chunk = this.copies[this.copyCursor++]
      if (chunk.state === 'pending') {
        this.start(chunk, true)
      }
    }
    while (this.merging < Math.min(MERGES_WAITING, this.concurrency) && this.mergeCursor < this.merges.length) {
      const chunk = this.merges[this.mergeCursor++]
      if (chunk.state === 'pending') this.start(chunk, false, true)
    }
    while (this.inFlight - this.copying - this.merging < this.concurrency && this.cursor < this.queue.length) {
      const chunk = this.queue[this.cursor++]
      // While its template is being read, the rest of a group waits for what comes out of it.
      if (chunk.state === 'pending' && (chunk.template || !chunk.group.busy)) {
        this.start(chunk, false)
      }
    }
  }

  private start(chunk: Chunk, isCopy: boolean, isMerge = false) {
    this.inFlight++
    this.copying += isCopy ? 1 : 0
    this.merging += isMerge ? 1 : 0
    chunk.state = 'loading'
    this.load(chunk)
      .catch(() => {
        chunk.state = 'gone'
        this.progress.missing++
      })
      .finally(() => {
        this.inFlight--
        this.copying -= isCopy ? 1 : 0
        this.merging -= isMerge ? 1 : 0
        if (this.cancelled) {
          return
        }
        if (chunk.isDropped && chunk.state === 'pending') {
          chunk.state = 'gone'
        }
        this.progress.done++
        this.pump()
        if (this.inFlight === 0 && this.waiting === 0) {
          // Out of work for now; the next plan either finds more or settles.
          this.planDirty = true
          this.planTime = -Infinity
        } else {
          this.report(STREAM_LABEL)
        }
      })
  }

  private async load(chunk: Chunk) {
    const group = chunk.group
    if (!chunk.template) {
      group.busy = true
      try {
        const tries = this.failed.get(group.path!) ?? 0
        const template = await this.prefab(group.path!)
        const failed = this.failed.get(group.path!) ?? 0
        if (!template && failed > tries && failed < READ_TURNS) {
          chunk.state = 'pending'
          return
        }
        if (!template || template.items.length + template.colliders.length + template.volumes.length + template.lights.length === 0) {
          group.missing = true
          if (!template) {
            this.progress.missing++
          }
          for (const seed of group.seeds) {
            seed.state = 'gone'
          }
        } else {
          await this.runExpand(group, template)
        }
      } finally {
        group.busy = false
        this.planDirty = true
      }
      return
    }
    // What is known of its size may already put it out of range.
    if (this.cancelled || !this.inRange(chunk, this.camera)) {
      chunk.state = 'pending'
      return
    }
    const template = chunk.template
    const owner: Owner = { id: chunk.id, lod: chunk.lod, tier: chunk.tier, cells: chunk.cells, area: chunk.area }
    const meshKeys = meshKeysOf(template)
    const visible = this.props.visibilityMask(template, chunk.placements)
    if (!visible.includes(1)) {
      // Another biome's.
      chunk.state = 'gone'
      return
    }
    const materialKeys = materialKeysOf(template, visible)
    const learning = meshKeys.some((k) => !this.meshRadius.has(k))
    let content: PendingContent | null
    if (group.instanced) {
      let meshes: Map<string, MeshData | null>
      try {
        meshes = await this.acquireMeshes(meshKeys)
      } finally {
        this.learned(group, learning)
      }
      if (this.cancelled || !this.inRange(chunk, this.camera)) {
        this.releaseMeshes(meshKeys)
        chunk.state = 'pending'
        return
      }
      let materials: Map<string, MaterialEntry | null>
      try {
        materials = await this.acquireMaterials(materialKeys, this.textureDistance(chunk, this.camera))
      } catch (ex) {
        this.releaseMeshes(meshKeys)
        throw ex
      }
      if (this.cancelled || !this.inRange(chunk, this.camera)) {
        this.releaseMeshes(meshKeys)
        this.releaseMaterials(materialKeys)
        chunk.state = 'pending'
        return
      }
      chunk.meshKeys = meshKeys
      content = await this.budget.schedule(WorkPriority.Geometry, () => this.commit(chunk, materialKeys, () => this.props.addInstanced(template, meshes, materials, chunk.placements, owner)))
    } else {
      // Merged content: decoded and baked in the merge worker by mesh key, so its meshes never
      // pass through the render thread; only the finished buffers come back.
      const materials = await this.acquireMaterials(materialKeys, this.textureDistance(chunk, this.camera))
      if (this.cancelled || !this.inRange(chunk, this.camera)) {
        this.releaseMaterials(materialKeys)
        this.learned(group, learning)
        chunk.state = 'pending'
        return
      }
      let result
      try {
        result = await this.client.merge(this.mergeRequest(template, meshKeys, materials, chunk.placements, visible))
        meshKeys.forEach((key, i) => {
          if (!this.meshRadius.has(key)) {
            this.meshRadius.set(key, result!.radii[i])
          }
        })
      } catch (ex) {
        this.releaseMaterials(materialKeys)
        throw ex
      } finally {
        this.learned(group, learning)
      }
      if (this.cancelled) {
        this.releaseMaterials(materialKeys)
        return
      }
      const groups = result.groups
      chunk.bytes = mergedBytes(groups)
      content = await this.budget.schedule(WorkPriority.Geometry, () => this.commit(chunk, materialKeys, () => this.props.addMerged(template, groups, materials, chunk.placements, owner)))
    }
    if (!content) {
      return
    }
    // Hidden until its programs are compiled; the textures it samples catch up on their own.
    await this.warmup.prepare(content.objects)
    chunk.ready = true
    group.seen[chunk.tier] = true
    content.reveal()
    if (chunk.isDropped) {
      this.retire(new Set([chunk]))
    }
    // Now that it can be taken out, the next plan may find room.
    this.planDirty ||= this.used > this.memoryBudget
  }

  /** Mesh sizes became known: what is in range has to be worked out again. */
  private learned(group: StreamGroup, learning: boolean) {
    if (learning) {
      group.version++
      this.planDirty = true
    }
  }

  /** Puts a chunk's content into the scene (within the frame budget), or lets go of it if loading was cancelled meanwhile. */
  private commit(chunk: Chunk, materialKeys: string[], add: () => PendingContent): PendingContent | null {
    if (this.cancelled) {
      return null
    }
    const content = add()
    chunk.materialKeys = materialKeys
    chunk.state = 'loaded'
    this.loaded.push(chunk)
    if (chunk.isBuried === null) {
      chunk.isBuried = content.isBuried
      chunk.rangeVersion = -1
      chunk.group.known++
      chunk.group.buried += content.isBuried ? 1 : 0
      if (content.isBuried && chunk.group.known === 2) {
        chunk.group.version++
      }
    }
    this.stats.loaded++
    this.latest = chunk.group.path ?? ''
    this.updateStats()
    return content
  }

  private mergeRequest(template: TemplateData, meshKeys: string[], materials: Map<string, MaterialEntry | null>, placements: Placement[], visible: Uint8Array): MergeRequest {
    const meshIndex = new Map(meshKeys.map((k, i) => [k, i]))
    const matrices = new Float32Array(placements.length * 16)
    placements.forEach((p, i) => matrices.set(p.matrix, i * 16))
    return {
      items: template.items.map((item) => ({
        mesh: meshIndex.get(item.mesh) ?? -1,
        matrix: item.matrix,
        lodCenter: item.lodCenter,
        lodMin: lodBand(item)?.min ?? 0,
        lodMax: lodBand(item)?.max ?? 0,
        lodCull: mergedCull(lodBand(item)?.cull ?? Infinity),
        isBeforeLast: lodBand(item)?.isBeforeLast,
        castShadows: item.castShadows,
        isShadowOnly: item.isShadowOnly,
        materials: item.materials,
        hlodMax: item.hlodMax,
        hlodCenter: item.hlodCenter,
      })),
      meshKeys,
      placements: matrices,
      visible,
      materials: [...materials].filter(([, entry]) => !!entry).map(([key]) => key),
      tiled: [...materials].filter(([, entry]) => entry?.tiled).map(([key]) => key),
    }
  }

  private updateStats() {
    this.stats.materials = this.materialRefs.size + this.unusedMaterials.size
    this.stats.textures = this.textureRefs.size
    this.stats.meshes = this.meshes.size
  }

  dispose() {
    this.cancelled = true
    this.settle()
    this.pending = []
    this.loaded = []
    this.queue = []
    this.copies = []
    this.merges = []
    this.solids = []
    this.emitting = []
    this.motion?.dispose()
    this.unread = []
    this.resizes = []
    this.volumes.clear()
    this.lights.clear()
    this.materials.dispose()
    for (const pending of this.textures.values()) {
      pending.then((t) => t?.dispose())
    }
    this.textures.clear()
    this.textureRefs.clear()
    this.textureSizes.clear()
    this.textureLevels.clear()
    this.heldMaterials.clear()
    this.textureTotal = 0
    this.meshes.clear()
    this.meshRefs.clear()
    this.idleMeshes.clear()
    this.materialRefs.clear()
    this.unusedMaterials.clear()
    this.materialData.clear()
    this.templates.clear()
  }
}

function cellKey(x: number, z: number) {
  const cx = Math.floor(x / STREAM_CELL) + 1024
  const cz = Math.floor(z / STREAM_CELL) + 1024
  return cx * 2048 + cz
}
