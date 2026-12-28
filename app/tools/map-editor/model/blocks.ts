import { shallowRef } from 'vue'
import { type Built, BuiltBlocks } from '../../building/built'
import { partsShown } from '../../building/conditions'
import type { AssetClient } from '../../rust-files/client'
import { blockSkin, type Paper } from '../../rust-files/building/block-look'
import type { Block, BlockLook } from '../../rust-files/building/blocks'
import type { PaintColor } from '../../rust-files/building/colors'
import type { SkinParts } from '../../rust-files/building/skin-parts'
import { withSkin } from '../../rust-files/skin'
import { prefabId } from '../../server/protocol'
import { type CustomPrefab, optionsIn } from './custom-prefabs'
import type { Change, MapDocument } from './document'
import type { ObjectOptions } from './logic'
import type { MapObject } from './objects'
import { quaternionOf } from './transform'

/** Where the game has all its building blocks. */
const FOLDER = 'assets/prefabs/building core/'
export const isBlockPath = (path: string | undefined) => !!path?.startsWith(FOLDER)

/** What is set for one of them. */
export type BlockSettings = Pick<ObjectOptions, 'skin' | 'device'>
type Standing = Pick<MapObject, 'prefab' | 'position' | 'rotation'>

const NO_PAPER: [Paper | null, Paper | null] = [null, null]
const papersOf = (settings?: BlockSettings | null) => (settings?.device?.papers ?? NO_PAPER) as [Paper | null, Paper | null]

/** The building blocks of a map: what they are made of, and which parts of them show next to the others. */
export class Blocks {
  /** Everything the building plan has. Empty until someone needs it. */
  readonly catalog = shallowRef<Block[]>([])
  /** By the name of a set, what sheet metal containers can be painted in. */
  readonly colors = shallowRef<Record<string, PaintColor[]>>({})
  readonly built = new BuiltBlocks()
  /** Goes up whenever a block or how it looks changes. */
  version = 0
  private byPrefab = new Map<number, Block>()
  /** By the path of a look. Null while they are being read. */
  private readonly parts = new Map<string, SkinParts | null>()
  /** Goes up with each of them. */
  private readonly partsRead = shallowRef(0)
  private readonly looks = new Map<number, string>()
  private readonly settings = new Map<number, ObjectOptions>()
  private client: AssetClient | null = null
  private loading: Promise<void> | null = null
  private document: MapDocument | null = null
  /** Set by the view: these look different now. */
  onChange: (keys: number[]) => unknown = () => {}

  /** Starts over with another map. */
  follow(document: MapDocument | null) {
    this.document = document
    this.settings.clear()
    for (const item of document?.logic.values() ?? []) if (item.kind === 'options') this.settings.set(item.object, item)
    this.fill()
  }

  /** Call before anything is drawn out of the game's files. Resolves once the blocks of the map have their looks. */
  async use(client: AssetClient, pathOf: (prefab: number) => string | undefined) {
    if (client !== this.client) {
      this.client = client
      this.loading = null
      this.byPrefab = new Map()
      this.catalog.value = []
      this.parts.clear()
      this.fill()
    }
    this.pathOf = pathOf
    for (const { prefab } of this.document?.objects.values() ?? []) if (isBlockPath(pathOf(prefab))) return this.load()
  }

  private pathOf: (prefab: number) => string | undefined = () => undefined

  /** Reads what the building plan has. */
  load(): Promise<void> {
    const { client } = this
    if (!client) return Promise.resolve()
    return (this.loading ??= (async () => {
      const [blocks, colors] = await Promise.all([client.blocks(), client.colorSets()])
      if (client !== this.client) return
      this.byPrefab = new Map(blocks.map((x) => [prefabId(x.path), x]))
      this.colors.value = colors
      this.catalog.value = blocks
      this.fill()
      const paths = new Set([...this.built.values()].map((x) => x.look.path))
      await Promise.all([...paths].map((x) => this.readParts(x)))
    })().catch((ex) => {
      this.loading = null
      throw ex
    }))
  }

  blockOf(prefab: number) {
    return this.byPrefab.get(prefab)
  }

  optionsOf(key: number): ObjectOptions | undefined {
    return this.settings.get(key)
  }

  /** The colors a look can have. Undefined for what has only one, or isn't read yet. */
  paintOf(path: string | undefined): PaintColor[] | undefined {
    void this.partsRead.value
    if (path && !this.parts.has(path)) void this.readParts(path)
    const name = path && this.parts.get(path)?.colors
    return name ? this.colors.value[name] : undefined
  }

  /** What a block is made of, by its settings. Twigs without any. */
  lookIn(block: Block, settings?: BlockSettings | null): BlockLook {
    const grade = settings?.device?.grade ?? 0
    const same = block.looks.filter((x) => x.grade === grade)
    return same.find((x) => x.skin === (settings?.skin || '0')) ?? same.find((x) => x.skin === '0') ?? block.looks[0]
  }

  /** What to draw an object with. Undefined for what isn't a building block, or while nothing is known of it. */
  lookOf(key: number) {
    return this.looks.get(key)
  }

  /** Things changed on the map. Gives the keys of those that look different now. */
  change({ objects, logic }: Change): number[] {
    const changed = new Set<number>()
    for (const { before, after } of logic) {
      if (before && 'kind' in before && before.kind === 'options') {
        this.settings.delete(before.object)
        changed.add(before.object)
      }
      if (after && 'kind' in after && after.kind === 'options') {
        this.settings.set(after.object, after)
        changed.add(after.object)
      }
    }
    for (const { key, after } of objects) {
      changed.add(key)
      if (after && !this.catalog.value.length && isBlockPath(this.pathOf((after as MapObject).prefab))) void this.load().catch(() => {})
    }
    if (!this.catalog.value.length) return []
    const touched = new Set<number>()
    for (const key of changed) {
      const object = this.document?.objects.get(key)
      const built = object && this.builtOf(key, object, this.settings.get(key))
      if (!built && !this.built.get(key)) continue
      for (const x of built ? this.built.set(built) : this.built.delete(key)) touched.add(x)
      if (!built) this.looks.delete(key)
    }
    return this.refresh(touched)
  }

  private builtOf(key: number, { prefab, position, rotation }: Standing, settings?: BlockSettings | null): Built | null {
    const block = this.byPrefab.get(prefab)
    if (!block) return null
    const { x, y, z, w } = quaternionOf(rotation)
    const [soft, hard] = papersOf(settings)
    return { key, block, look: this.lookIn(block, settings), position, rotation: [x, y, z, w], color: settings?.device?.color ?? 0, hasPaper: [!!soft, !!hard] }
  }

  private fill() {
    this.built.clear()
    this.looks.clear()
    if (!this.document || !this.catalog.value.length) return
    const all: Built[] = []
    for (const object of this.document.objects.values()) {
      const built = this.builtOf(object.key, object, this.settings.get(object.key))
      if (built) all.push(built)
    }
    this.built.fill(all)
    this.onChange(this.refresh(all.map((x) => x.key)))
  }

  /** Works out the looks of these again. Gives those that have another one. */
  private refresh(keys: Iterable<number>) {
    const out: number[] = []
    this.version++
    for (const key of keys) {
      const built = this.built.get(key)
      if (!built) continue
      const look = this.composed(built, this.built, this.settings.get(key))
      if (look === this.looks.get(key)) continue
      this.looks.set(key, look)
      out.push(key)
    }
    return out
  }

  private composed(built: Built, among: BuiltBlocks, settings?: BlockSettings | null) {
    const { look: { path }, color } = built
    const parts = this.parts.get(path)
    if (parts === undefined) void this.readParts(path)
    if (!parts) return path
    return withSkin(path, blockSkin({ parts: partsShown(built, parts.parts, among), color: parts.colors ? color : 0, papers: papersOf(settings) }))
  }

  private async readParts(path: string) {
    const { client } = this
    if (!client || this.parts.has(path)) return
    this.parts.set(path, null)
    const parts = (await client.skinParts(path).catch(() => null)) ?? { parts: [] }
    if (client !== this.client) return
    this.parts.set(path, parts)
    this.partsRead.value++
    this.onChange(this.refresh([...this.built.values()].flatMap((x) => (x.look.path === path ? [x.key] : []))))
  }

  /** What to draw some that aren't on the map with, next to each other. Undefined for those that aren't blocks. */
  async looksOf(objects: Standing[], settingsOf: (place: number) => BlockSettings | undefined): Promise<(string | undefined)[]> {
    if (!objects.some((x) => isBlockPath(this.pathOf(x.prefab)))) return objects.map(() => undefined)
    await this.load()
    const all = objects.map((x, i) => this.builtOf(i, x, settingsOf(i)))
    const among = new BuiltBlocks()
    among.fill(all.filter((x) => x !== null))
    const paths = new Set([...among.values()].map((x) => x.look.path))
    await Promise.all([...paths].map((x) => this.partsOf(x)))
    return all.map((x, i) => (x ? this.composed(x, among, settingsOf(i)) : undefined))
  }

  /** The same for an own prefab. */
  looksIn(prefab: Pick<CustomPrefab, 'objects' | 'logic'>) {
    const settings = optionsIn(prefab)
    return this.looksOf(prefab.objects, (i) => settings.get(i))
  }

  /** The same for one block by itself. */
  async partsOf(path: string) {
    if (!this.parts.has(path)) await this.readParts(path)
    // Someone else may have asked first.
    while (this.parts.get(path) === null) await new Promise((resolve) => setTimeout(resolve, 20))
    return this.parts.get(path)
  }

  /** What one looks like at a place where it isn't yet. Null while its parts are being read. */
  lookAt(built: Built, settings: BlockSettings) {
    if (!this.parts.get(built.look.path)) {
      void this.readParts(built.look.path)
      return null
    }
    const among = new BuiltBlocks()
    among.fill([...this.built.near(built.position, 8), built])
    return this.composed(built, among, settings)
  }
}
