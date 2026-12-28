import { computed, ref, shallowRef } from 'vue'
import type { PrefabStamp } from '../../rust-files/world-rules'
import type { Vec3 } from '../format/world-file'
import { Ground, HalfReader, VectorReader } from '../generate/ground'
import { captureLand, fadeFor } from '../terrain/capture-land'
import { smooth } from '../terrain/noise'
import { retouched, widened } from '../terrain/retouch-land'
import { giveLogic } from './carried-logic'
import { type CustomPrefab, packed } from './custom-prefabs'
import { MapDocument } from './document'
import { type Grid, type Grids, emptyGrids, GRID_NAMES, mapsOf, shortOf } from './grids'
import { B, S, T } from './layers'
import type { MapObject } from './objects'

/** Metres of flat land there are at least around what stands in the middle. */
const ROOM = 130
/** Metres over which the land then goes down into the sea, and how deep that is. */
const SLOPE = 90
const SEABED = -25
const [SMALLEST, LARGEST] = [1024, 4096]
/** Metres the lowest land of a prefab is over the sea. */
const DRY = 5
/** How high most of them stand. */
const USUAL = 12
/** What belongs into the sea has this much water around it. */
const DEPTH = -12

/** What is put on a stage: a prefab, or what a monument of the game is made of. */
export type Staged = Pick<CustomPrefab, 'name' | 'objects' | 'logic' | 'land'>
type Shown = (object: Pick<MapObject, 'prefab' | 'scale' | 'isScaled' | 'position' | 'rotation'>) => Pick<MapObject, 'position' | 'rotation' | 'scale'>

/** So many places along each side are looked at for how low land gets. */
const LOOKS = 128

/** The lowest its own land gets, from its base, and whether there is sea in it. */
function lowestOf({ height, blend, topology, topologyMask, offset, size, radius, extents }: PrefabStamp) {
  let lowest = 0
  if (height) {
    const [heights, shares] = [new HalfReader(height), blend && new VectorReader(blend)]
    for (let i = 0; i < LOOKS * LOOKS; i++) {
      const [u, v] = [((i % LOOKS) + 0.5) / LOOKS, (Math.floor(i / LOOKS) + 0.5) / LOOKS]
      // Where it has no say about the land, anything can be in the picture.
      const isIts = shares ? shares.at(u, v, 3) > 0.1 : Math.hypot((u - 0.5) * size[0], (v - 0.5) * size[2]) < (radius || extents[0])
      if (isIts) lowest = Math.min(lowest, offset[1] + heights.at(u, v) * size[1])
    }
  }
  // The sea and what is off the coast are both in the first byte.
  const isAtSea = !!(topologyMask & T.Ocean) && !!topology?.pixels.some((x, i) => i % 4 === 0 && x & T.Ocean)
  return { lowest, isAtSea }
}

const copyOf = (grids: Grids) => Object.fromEntries(GRID_NAMES.map((x) => [x, { ...grids[x], data: grids[x].data.slice() }])) as Grids

/** An island with nothing on it but one prefab in its middle, to change that by itself. It is a map as any other, so every tool works on it. */
export class PrefabStage {
  readonly document: MapDocument
  /** Where the base of the prefab is. */
  readonly base: Vec3
  /** As it was saved last. Null for a copy of what isn't somebody's own, until it is saved. */
  readonly saved = shallowRef<CustomPrefab | null>(null)
  /** What somebody picked. Until then it has land when it had some, and once its land is shaped. */
  private readonly landPicked = ref<boolean | null>(null)
  private readonly isShaped = ref(false)
  private readonly savedLand = shallowRef<PrefabStamp | undefined>()
  private readonly savedName = ref('')
  readonly hasLand = computed({ get: () => this.landPicked.value ?? (!!this.savedLand.value || (this.isShaped.value && this.document.isChanged.value)), set: (value) => (this.landPicked.value = value) })
  private readonly reachPicked = ref<number | null>(null)
  /** Metres around its middle, up to where its land starts to blend into other land. */
  readonly reach = computed({ get: () => this.reachPicked.value ?? this.usualReach, set: (value) => (this.reachPicked.value = value) })
  readonly isChanged = computed(() => this.document.isChanged.value || this.document.name.value !== this.savedName.value || this.hasLand.value !== !!this.savedLand.value || (this.hasLand.value && this.isReachOther))

  /** Which of its objects is which of the prefab that was saved last, and how each was then. */
  private known = new Map<number, { index: number; object: MapObject }>()
  private parts: CustomPrefab['objects'] = []
  /** How high the island is without anything on it. Zero is the sea. */
  private readonly ground: number
  private readonly bare: Grid
  /** The land as it was when it was saved. */
  private before!: Grids

  constructor({ name, objects, logic, land }: Staged, saved: CustomPrefab | null, private readonly shown: Shown, /** What the game keeps at the height of the sea. */ isAfloat = false) {
    const far = (x: number, z: number) => Math.max(Math.abs(x), Math.abs(z))
    const reach = Math.max(...objects.map((x) => far(x.position[0], x.position[2])), land ? far(land.offset[0], land.offset[2]) + Math.max(land.radius, land.extents[0], land.extents[2]) : 0, 0)
    const size = Math.min(LARGEST, Math.max(SMALLEST, 2 ** Math.ceil(Math.log2((reach + ROOM + SLOPE) * 2))))
    const { lowest, isAtSea } = land ? lowestOf(land) : { lowest: 0, isAtSea: false }
    const isWet = isAfloat || isAtSea
    this.base = [0, isWet ? 0 : Math.max(USUAL, Math.ceil(DRY - lowest)), 0]
    this.ground = isWet ? DEPTH : this.base[1]
    const grids = islandOf(size, this.ground)
    this.bare = { ...grids.height, data: grids.height.data.slice() }
    if (land) new Ground(grids, size).stamp(land, ...this.base, 0)
    this.document = new MapDocument({ version: 10, time: 0, size, maps: mapsOf(grids, []), objects: { count: 0, ids: new Uint32Array(), places: new Float32Array(), category: new Uint16Array(), categories: [] }, paths: [] }, name)
    const { document, base } = this
    const made = objects.map((x): MapObject => ({ key: document.nextKey(), prefab: x.prefab, category: x.category, position: [x.position[0] + base[0], x.position[1] + base[1], x.position[2] + base[2]], rotation: x.rotation, scale: x.scale, isScaled: x.isScaled }))
    for (const x of made) document.objects.set(x.key, x)
    for (const x of logic ? giveLogic(logic, objects, made, document.nextKey, []) : []) document.logic.set(x.key, x)
    this.savedLand.value = land
    this.note(saved, objects, made)
    this.savedName.value = name
    document.listen({ onGrid: () => (this.isShaped.value = true) })
  }

  /** How far the land goes that it was saved with. */
  private get usualReach() {
    const { value: land } = this.savedLand
    if (land) return Math.max(1, Math.round((land.radius || land.extents[0]) - land.fade))
    void this.document.revision.value
    let reach = 0
    for (const { position } of this.document.objects.values()) reach = Math.max(reach, Math.hypot(position[0] - this.base[0], position[2] - this.base[2]))
    return Math.min(400, Math.ceil(reach + 10))
  }

  private get isReachOther() {
    return this.reachPicked.value !== null && this.reachPicked.value !== this.usualReach
  }

  /** The circle its land ends at. Null when it goes without. */
  get edge() {
    if (!this.hasLand.value) return null
    const { value: land } = this.savedLand
    const isSame = land && !this.isReachOther
    return { x: this.base[0] + (isSame ? land.offset[0] : 0), z: this.base[2] + (isSame ? land.offset[2] : 0), radius: isSame ? land.radius || land.extents[0] : this.reach.value + fadeFor(this.reach.value) }
  }

  private note(saved: CustomPrefab | null, parts: CustomPrefab['objects'], objects: MapObject[], grids = copyOf(this.document.grids)) {
    this.saved.value = saved
    this.parts = parts
    this.known = new Map(objects.map((object, index) => [object.key, { index, object }]))
    this.before = grids
  }

  /**
   * What there is to save now. `origins` has for each part which one of the prefab saved last it was, or null for a new one.
   * Call `keep` once it is saved: what somebody changes until then isn't in it.
   */
  now(): { made: Staged; origins: (number | null)[]; keep: (prefab: CustomPrefab) => void } {
    const { document, base } = this
    const objects = [...document.objects.values()]
    const made = packed(objects, document.logic.values(), base, (x) => this.shown(x))
    const known = objects.map((x) => this.known.get(x.key))
    // Adding and taking away its height again leaves traces behind the comma. What nobody touched is the way it was.
    made.objects = made.objects.map((x, i) => (known[i]?.object === objects[i] ? this.parts[known[i].index] : x))
    const { newest } = document
    const { value: name } = document.name
    const grids = copyOf(document.grids)
    return {
      made: { name: name.trim() || 'My prefab', ...made, land: this.landNow() },
      origins: known.map((x) => x?.index ?? null),
      keep: (prefab) => {
        document.markSaved(newest)
        this.note(prefab, prefab.objects, objects, grids)
        this.savedLand.value = prefab.land
        this.landPicked.value = this.reachPicked.value = null
        this.isShaped.value = false
        this.savedName.value = prefab.name
        if (document.name.value === name) document.name.value = prefab.name
      },
    }
  }

  private landNow() {
    if (!this.hasLand.value) return undefined
    const { document: { grids, size }, base, bare, before } = this
    const { value: land } = this.savedLand
    if (land && !this.isReachOther) return retouched(land, { size, base, bare, before, now: grids })
    const captured = captureLand(grids, size, base, this.reach.value)
    // Its heights are as they are here. Of the rest only what somebody changed is in it, and not the ground of this island.
    if (land) return retouched(widened(land, captured, base, grids.splat, size), { size, base, bare, before: { ...before, height: land.height ? grids.height : before.height }, now: grids })
    const { splat0: _, splat1: __, biome: ___, topology: ____, alpha: _____, ...heights } = captured
    return retouched(heights, { size, base, bare, before: { ...islandOf(size, this.ground), height: grids.height }, now: grids })
  }
}

/** Flat in the middle, and down into the sea all around. */
function islandOf(size: number, height: number) {
  const grids = emptyGrids(size)
  const { res, data } = grids.height
  const flat = size / 2 - SLOPE - 30
  for (let i = 0; i < data.length; i++) {
    const far = Math.hypot(((i % res) / (res - 1) - 0.5) * size, (Math.floor(i / res) / (res - 1) - 0.5) * size)
    data[i] = shortOf(height + (Math.min(height, SEABED) - height) * smooth(flat, flat + SLOPE, far))
  }
  const cells = grids.splat.res ** 2
  // Nothing grows on sand, so nothing small gets lost.
  ;(grids.splat.data as Uint8Array).fill(255, cells * S.Sand, cells * (S.Sand + 1))
  ;(grids.biome.data as Uint8Array).fill(255, cells * B.Temperate, cells * (B.Temperate + 1))
  return grids
}

